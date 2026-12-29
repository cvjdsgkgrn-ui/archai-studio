use std::env;
use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

const PORT_PREFERENCE: [u16; 6] = [4399, 4400, 4401, 4402, 4403, 4404];
const LOG_MAX_BYTES: u64 = 2 * 1024 * 1024;
const HEALTH_TIMEOUT: Duration = Duration::from_secs(30);
const SHELL_VERSION: &str = env!("CARGO_PKG_VERSION");

struct BootTarget {
    bundle_cjs: PathBuf,
    client_dir: PathBuf,
    hot_version: String,
    is_hot_update: bool,
}

fn timestamp_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn compare_semver(a: &str, b: &str) -> i32 {
    let parse = |s: &str| -> [u32; 3] {
        let mut out = [0u32; 3];
        let clean = s.trim().trim_start_matches(['v', 'V']);
        for (i, part) in clean.split('.').take(3).enumerate() {
            let digits: String = part.chars().take_while(|c| c.is_ascii_digit()).collect();
            out[i] = digits.parse::<u32>().unwrap_or(0);
        }
        out
    };
    let pa = parse(a);
    let pb = parse(b);
    for i in 0..3 {
        if pa[i] > pb[i] {
            return 1;
        }
        if pa[i] < pb[i] {
            return -1;
        }
    }
    0
}

fn append_log(log_file: &Path, line: &str) {
    if let Some(parent) = log_file.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(meta) = fs::metadata(log_file) {
        if meta.len() > LOG_MAX_BYTES {
            let rotated = log_file.with_extension("log.1");
            let _ = fs::rename(log_file, rotated);
        }
    }
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(log_file) {
        let _ = writeln!(f, "[{}] {}", timestamp_secs(), line);
    }
}

fn stop_child(holder: &Arc<Mutex<Option<Child>>>, log_file: Option<&Path>) {
    let Ok(mut guard) = holder.lock() else {
        return;
    };
    let Some(mut child) = guard.take() else {
        return;
    };
    if let Some(lf) = log_file {
        append_log(lf, "[api] 桌面壳退出，关闭本地服务");
    }
    #[cfg(unix)]
    {
        let pid = child.id().to_string();
        let _ = Command::new("kill").args(["-TERM", &pid]).status();
        for _ in 0..20 {
            if let Ok(Some(_)) = child.try_wait() {
                return;
            }
            thread::sleep(Duration::from_millis(50));
        }
    }
    let _ = child.kill();
    let _ = child.wait();
}

fn free_port() -> Result<u16, String> {
    for port in PORT_PREFERENCE {
        if let Ok(listener) = TcpListener::bind(("127.0.0.1", port)) {
            drop(listener);
            return Ok(port);
        }
    }
    let listener =
        TcpListener::bind(("127.0.0.1", 0)).map_err(|e| format!("无法分配本机端口：{e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("读取分配端口失败：{e}"))?
        .port();
    drop(listener);
    Ok(port)
}

fn strip_win_verbatim(p: PathBuf) -> PathBuf {
    #[cfg(windows)]
    if let Some(s) = p.to_str() {
        if let Some(stripped) = s.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{stripped}"));
        }
        if let Some(stripped) = s.strip_prefix(r"\\?\") {
            return PathBuf::from(stripped);
        }
    }
    p
}

fn resolve_data_dir(app: &tauri::App) -> Result<PathBuf, String> {
    if let Ok(explicit) = env::var("ARCHAI_DATA_DIR") {
        let trimmed = explicit.trim();
        if !trimmed.is_empty() {
            return Ok(strip_win_verbatim(PathBuf::from(trimmed)));
        }
    }
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("读取系统应用数据目录失败：{e}"))?;
    Ok(strip_win_verbatim(base.join("data")))
}

fn resolve_hot_update_dir(data_dir: &Path) -> PathBuf {
    data_dir
        .parent()
        .map(|p| p.join("hot-update"))
        .unwrap_or_else(|| data_dir.join("hot-update"))
}

fn has_runtime_files(dir: &Path) -> bool {
    let node_name = if cfg!(windows) { "node.exe" } else { "node" };
    dir.join("package.json").is_file()
        && dir.join("bin").join(node_name).is_file()
        && dir.join("packages/api/dist/bundle.cjs").is_file()
        && dir.join("packages/web/dist/index.html").is_file()
}

fn resolve_resources_root(app: &tauri::App) -> Result<PathBuf, String> {
    if let Ok(res_dir) = app.path().resource_dir() {
        let res_dir = strip_win_verbatim(res_dir);
        let bundled = res_dir.join("resources");
        if has_runtime_files(&bundled) {
            return Ok(bundled);
        }
        if has_runtime_files(&res_dir) {
            return Ok(res_dir);
        }
    }
    let dev_res = strip_win_verbatim(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources"));
    if has_runtime_files(&dev_res) {
        return Ok(dev_res);
    }
    Err(format!(
        "找不到内置运行资源（node / bundle.cjs / web/dist）。\n请先运行：node desktop-tauri/scripts/prepare-resources.mjs\n已检查：{}",
        dev_res.display()
    ))
}

fn resolve_boot_target(
    resources_root: &Path,
    hot_update_dir: &Path,
    disable_hot_update: bool,
) -> BootTarget {
    if !disable_hot_update {
        let pointer_file = hot_update_dir.join("active.json");
        if let Ok(raw) = fs::read_to_string(&pointer_file) {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                let version = val
                    .get("version")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim();
                let dir_rel = val
                    .get("dir")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim();
                let min_shell = val
                    .get("minShellVersion")
                    .and_then(|v| v.as_str())
                    .unwrap_or("0.0.0")
                    .trim();

                let safe_rel = !dir_rel.is_empty()
                    && !dir_rel.contains("..")
                    && !dir_rel.starts_with('/')
                    && !dir_rel.starts_with('\\');

                if !version.is_empty()
                    && safe_rel
                    && compare_semver(SHELL_VERSION, min_shell) >= 0
                {
                    let hot_root = hot_update_dir.join(dir_rel);
                    let hot_bundle = hot_root.join("bundle.cjs");
                    let hot_web = hot_root.join("web");
                    if hot_bundle.is_file() && hot_web.join("index.html").is_file() {
                        return BootTarget {
                            bundle_cjs: hot_bundle,
                            client_dir: hot_web,
                            hot_version: version.to_string(),
                            is_hot_update: true,
                        };
                    }
                }
            }
        }
    }

    BootTarget {
        bundle_cjs: resources_root.join("packages/api/dist/bundle.cjs"),
        client_dir: resources_root.join("packages/web/dist"),
        hot_version: String::new(),
        is_hot_update: false,
    }
}

fn rollback_hot_update(hot_update_dir: &Path, version: &str, reason: &str, log_file: &Path) {
    append_log(
        log_file,
        &format!("[hot-update] v{version} 启动失败，自动回滚到内置版本：{reason}"),
    );
    let _ = fs::create_dir_all(hot_update_dir);
    let rollback_info = serde_json::json!({
        "version": version,
        "reason": reason,
        "at": timestamp_secs().to_string(),
    });
    let _ = fs::write(
        hot_update_dir.join("last-rollback.json"),
        serde_json::to_string_pretty(&rollback_info).unwrap_or_default(),
    );
    let _ = fs::remove_file(hot_update_dir.join("active.json"));
}

fn http_get_local(port: u16, req_path: &str) -> Result<(u16, String), String> {
    let mut stream = TcpStream::connect_timeout(
        &std::net::SocketAddr::from(([127, 0, 0, 1], port)),
        Duration::from_secs(2),
    )
    .map_err(|e| format!("连接 127.0.0.1:{port} 失败：{e}"))?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));

    let req = format!(
        "GET {req_path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
    );
    stream
        .write_all(req.as_bytes())
        .map_err(|e| format!("发送请求失败：{e}"))?;

    let mut raw = Vec::new();
    stream
        .read_to_end(&mut raw)
        .map_err(|e| format!("读取响应失败：{e}"))?;
    let text = String::from_utf8_lossy(&raw);
    let (head, body) = text
        .split_once("\r\n\r\n")
        .ok_or_else(|| "HTTP 响应格式无效".to_string())?;
    let status = head
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .and_then(|code| code.parse::<u16>().ok())
        .ok_or_else(|| "无法解析 HTTP 状态码".to_string())?;
    Ok((status, body.to_string()))
}

fn spawn_api(
    resources_root: &Path,
    data_dir: &Path,
    hot_update_dir: &Path,
    restart_signal: &Path,
    target: &BootTarget,
    log_file: &Path,
) -> Result<(Child, u16), String> {
    let port = free_port()?;
    let node_name = if cfg!(windows) { "node.exe" } else { "node" };
    let node_bin = resources_root.join("bin").join(node_name);
    let node_modules = resources_root.join("node_modules");

    if target.is_hot_update {
        append_log(
            log_file,
            &format!(
                "[hot-update] 使用热更版本 v{}（底座 v{SHELL_VERSION}）",
                target.hot_version
            ),
        );
    }

    let mut cmd = Command::new(&node_bin);
    cmd.arg(&target.bundle_cjs)
        .current_dir(resources_root)
        .env("ARCHAI_PORT", port.to_string())
        .env("ARCHAI_HOST", "127.0.0.1")
        .env("ARCHAI_DATA_DIR", data_dir)
        .env("ARCHAI_CLIENT_DIR", &target.client_dir)
        .env("ARCHAI_HOT_UPDATE_DIR", hot_update_dir)
        .env("ARCHAI_SHELL_VERSION", SHELL_VERSION)
        .env("ARCHAI_HOT_UPDATE_ACTIVE", &target.hot_version)
        .env("ARCHAI_RESTART_SIGNAL", restart_signal)
        .env("NODE_PATH", &node_modules)
        .env("NODE_ENV", "production")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("拉起本地服务失败（{}）：{e}", node_bin.display()))?;

    if let Some(stdout) = child.stdout.take() {
        let lf = log_file.to_path_buf();
        thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                append_log(&lf, &format!("[api] {line}"));
            }
        });
    }
    if let Some(stderr) = child.stderr.take() {
        let lf = log_file.to_path_buf();
        thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                append_log(&lf, &format!("[api:err] {line}"));
            }
        });
    }

    Ok((child, port))
}

fn log_tail(log_file: &Path, lines: usize) -> String {
    let Ok(text) = fs::read_to_string(log_file) else {
        return String::new();
    };
    let all: Vec<&str> = text.lines().collect();
    let start = all.len().saturating_sub(lines);
    all[start..].join("\n")
}

fn wait_healthy(port: u16, child: &mut Child, log_file: &Path) -> Result<(), String> {
    let deadline = Instant::now() + HEALTH_TIMEOUT;
    let mut last_err = String::new();
    while Instant::now() < deadline {
        match child.try_wait() {
            Ok(Some(status)) => {
                thread::sleep(Duration::from_millis(120));
                let tail = log_tail(log_file, 25);
                return Err(format!(
                    "后端进程已提前退出（status={status}）\n日志：{}\n{tail}",
                    log_file.display()
                ));
            }
            Ok(None) => {}
            Err(e) => {
                return Err(format!("检查后端进程状态失败：{e}"));
            }
        }
        match http_get_local(port, "/api/v1/health") {
            Ok((200, _)) => return Ok(()),
            Ok((status, _)) => last_err = format!("health HTTP {status}"),
            Err(e) => last_err = e,
        }
        thread::sleep(Duration::from_millis(200));
    }
    Err(format!(
        "后端 30 秒内没有就绪（{last_err}）\n日志：{}",
        log_file.display()
    ))
}

fn boot_api_with_rollback(
    resources_root: &Path,
    data_dir: &Path,
    hot_update_dir: &Path,
    restart_signal: &Path,
    log_file: &Path,
) -> Result<(Child, u16, String), String> {
    let target = resolve_boot_target(resources_root, hot_update_dir, false);
    match spawn_api(
        resources_root,
        data_dir,
        hot_update_dir,
        restart_signal,
        &target,
        log_file,
    ) {
        Ok((mut child, port)) => {
            if let Err(err) = wait_healthy(port, &mut child, log_file) {
                let _ = child.kill();
                let _ = child.wait();
                if target.is_hot_update {
                    rollback_hot_update(hot_update_dir, &target.hot_version, &err, log_file);
                    let fallback = resolve_boot_target(resources_root, hot_update_dir, true);
                    let (mut fb_child, fb_port) = spawn_api(
                        resources_root,
                        data_dir,
                        hot_update_dir,
                        restart_signal,
                        &fallback,
                        log_file,
                    )?;
                    wait_healthy(fb_port, &mut fb_child, log_file)?;
                    return Ok((fb_child, fb_port, String::new()));
                }
                return Err(err);
            }
            Ok((child, port, target.hot_version))
        }
        Err(err) => {
            if target.is_hot_update {
                rollback_hot_update(hot_update_dir, &target.hot_version, &err, log_file);
                let fallback = resolve_boot_target(resources_root, hot_update_dir, true);
                let (mut fb_child, fb_port) = spawn_api(
                    resources_root,
                    data_dir,
                    hot_update_dir,
                    restart_signal,
                    &fallback,
                    log_file,
                )?;
                wait_healthy(fb_port, &mut fb_child, log_file)?;
                return Ok((fb_child, fb_port, String::new()));
            }
            Err(err)
        }
    }
}

fn write_server_info(data_dir: &Path, port: u16, pid: u32, hot_version: &str) {
    let url = format!("http://127.0.0.1:{port}");
    let server_info = serde_json::json!({
        "url": url,
        "pid": pid,
        "shell": "tauri",
        "shellVersion": SHELL_VERSION,
        "hotVersion": if hot_version.is_empty() { serde_json::Value::Null } else { serde_json::Value::String(hot_version.to_string()) },
        "at": timestamp_secs(),
    });
    let _ = fs::write(
        data_dir.join("server-info.json"),
        serde_json::to_string_pretty(&server_info).unwrap_or_default(),
    );
}

fn smoke_check(port: u16, data_dir: &Path, log_file: &Path) -> i32 {
    let url = format!("http://127.0.0.1:{port}");
    let report = data_dir.join("smoke.txt");
    let result = (|| -> Result<usize, String> {
        let (health_status, _) = http_get_local(port, "/api/v1/health")?;
        let (index_status, html) = http_get_local(port, "/")?;
        println!(
            "smoke: health={} index={} html={}B",
            health_status,
            index_status,
            html.len()
        );
        if health_status != 200 || index_status != 200 || !html.contains("ArchAI Studio") {
            return Err(format!(
                "服务起来了但内容不对（health={health_status}, index={index_status}）"
            ));
        }
        Ok(html.len())
    })();

    let line = match &result {
        Ok(bytes) => {
            append_log(log_file, "[smoke] ok");
            format!("ok {bytes}B {url}")
        }
        Err(msg) => {
            append_log(log_file, &format!("[smoke] failed: {msg}"));
            eprintln!("smoke failed: {msg}");
            format!("fail {msg}")
        }
    };
    let _ = fs::write(report, format!("{line}\n"));
    if result.is_ok() { 0 } else { 1 }
}

fn open_external(target: &str) {
    if !(target.starts_with("http://") || target.starts_with("https://")) {
        return;
    }
    #[cfg(target_os = "macos")]
    {
        let _ = Command::new("open").arg(target).spawn();
    }
    #[cfg(target_os = "windows")]
    {
        let _ = Command::new("cmd").args(["/C", "start", "", target]).spawn();
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let _ = Command::new("xdg-open").arg(target).spawn();
    }
}

fn unique_download_path(dir: &Path, file_name: &str) -> PathBuf {
    let candidate = dir.join(file_name);
    if !candidate.exists() {
        return candidate;
    }
    let stem = Path::new(file_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("archai-export");
    let ext = Path::new(file_name).extension().and_then(|s| s.to_str());
    for i in 1..1000 {
        let next_name = match ext {
            Some(e) if !e.is_empty() => format!("{stem} ({i}).{e}"),
            _ => format!("{stem} ({i})"),
        };
        let next = dir.join(next_name);
        if !next.exists() {
            return next;
        }
    }
    dir.join(format!("{}-{}", timestamp_secs(), file_name))
}

fn create_main_window(
    app: &tauri::App,
    port: u16,
    allowed_origin: Arc<Mutex<String>>,
    log_file: PathBuf,
) -> Result<(), String> {
    let origin = format!("http://127.0.0.1:{port}");
    if let Ok(mut g) = allowed_origin.lock() {
        *g = origin.clone();
    }
    let url: tauri::Url = origin
        .parse()
        .map_err(|e| format!("解析本地服务地址失败：{e}"))?;

    #[cfg(target_os = "macos")]
    let init_script =
        "window.__ARCHAI_DESKTOP__ = { platform: 'darwin', titlebarInset: true };";
    #[cfg(not(target_os = "macos"))]
    let init_script =
        "window.__ARCHAI_DESKTOP__ = { platform: 'desktop', titlebarInset: false };";

    let nav_origin = allowed_origin.clone();
    let new_win_origin = allowed_origin;
    let dl_log = log_file;

    let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
        .title("ArchAI Studio")
        .inner_size(1440.0, 940.0)
        .min_inner_size(1024.0, 700.0)
        .background_color(tauri::window::Color(242, 239, 230, 255))
        .initialization_script(init_script)
        .on_download(move |webview, event| {
            match event {
                DownloadEvent::Requested { url: _, destination } => {
                    if let Ok(dl_dir) = webview.app_handle().path().download_dir() {
                        let _ = fs::create_dir_all(&dl_dir);
                        let name = destination
                            .file_name()
                            .and_then(|n| n.to_str())
                            .filter(|n| !n.is_empty())
                            .unwrap_or("archai-export");
                        *destination = unique_download_path(&dl_dir, name);
                        append_log(&dl_log, &format!("[download] -> {}", destination.display()));
                    }
                }
                DownloadEvent::Finished { url: _, path, success } => {
                    append_log(
                        &dl_log,
                        &format!("[download] finished success={success} path={path:?}"),
                    );
                }
                _ => {}
            }
            true
        })
        .on_navigation(move |target| {
            let s = target.as_str();
            let allowed = nav_origin.lock().map(|g| g.clone()).unwrap_or_default();
            if !allowed.is_empty() && s.starts_with(&allowed) {
                return true;
            }
            open_external(s);
            false
        })
        .on_new_window(move |target, _features| {
            let s = target.as_str();
            let allowed = new_win_origin.lock().map(|g| g.clone()).unwrap_or_default();
            if !allowed.is_empty() && s.starts_with(&allowed) {
                return NewWindowResponse::Allow;
            }
            open_external(s);
            NewWindowResponse::Deny
        });

    #[cfg(target_os = "macos")]
    {
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true);
    }

    builder
        .build()
        .map(|_| ())
        .map_err(|e| format!("创建桌面窗口失败：{e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let child_holder = Arc::new(Mutex::new(None));
    let log_holder: Arc<Mutex<Option<PathBuf>>> = Arc::new(Mutex::new(None));
    let allowed_origin = Arc::new(Mutex::new(String::new()));

    let setup_child = child_holder.clone();
    let setup_log = log_holder.clone();
    let setup_origin = allowed_origin.clone();
    let exit_child = child_holder.clone();
    let exit_log = log_holder.clone();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
        }))
        .setup(move |app| {
            let data_dir = resolve_data_dir(app)?;
            fs::create_dir_all(&data_dir)
                .map_err(|e| format!("创建数据目录失败（{}）：{e}", data_dir.display()))?;
            let hot_update_dir = resolve_hot_update_dir(&data_dir);
            let restart_signal = hot_update_dir.join("restart.signal");
            let _ = fs::remove_file(&restart_signal);

            let log_file = data_dir.join("logs/desktop.log");
            if let Ok(mut g) = setup_log.lock() {
                *g = Some(log_file.clone());
            }

            let resources_root = resolve_resources_root(app)?;
            append_log(
                &log_file,
                &format!(
                    "[boot] resources={} data={} hot={}",
                    resources_root.display(),
                    data_dir.display(),
                    hot_update_dir.display()
                ),
            );

            let (child, port, hot_version) = boot_api_with_rollback(
                &resources_root,
                &data_dir,
                &hot_update_dir,
                &restart_signal,
                &log_file,
            )?;

            write_server_info(&data_dir, port, child.id(), &hot_version);

            if let Ok(mut g) = setup_child.lock() {
                *g = Some(child);
            }

            if env::var("ARCHAI_SMOKE").as_deref() == Ok("1") {
                let code = smoke_check(port, &data_dir, &log_file);
                stop_child(&setup_child, Some(&log_file));
                std::process::exit(code);
            }

            create_main_window(app, port, setup_origin.clone(), log_file.clone())?;

            // 监听后端写入的 restart.signal，收到后在 Tauri 内部无感重启本地服务并刷新主窗口
            let app_handle = app.handle().clone();
            let watch_child = setup_child.clone();
            let watch_origin = setup_origin;
            thread::spawn(move || {
                loop {
                    thread::sleep(Duration::from_millis(400));
                    if !restart_signal.is_file() {
                        continue;
                    }
                    let _ = fs::remove_file(&restart_signal);
                    append_log(&log_file, "[hot-update] 收到无感重载信号，重启本地服务");
                    stop_child(&watch_child, Some(&log_file));
                    thread::sleep(Duration::from_millis(200));

                    match boot_api_with_rollback(
                        &resources_root,
                        &data_dir,
                        &hot_update_dir,
                        &restart_signal,
                        &log_file,
                    ) {
                        Ok((next_child, next_port, next_hot)) => {
                            write_server_info(&data_dir, next_port, next_child.id(), &next_hot);
                            if let Ok(mut g) = watch_child.lock() {
                                *g = Some(next_child);
                            }
                            let next_origin = format!("http://127.0.0.1:{next_port}");
                            if let Ok(mut g) = watch_origin.lock() {
                                *g = next_origin.clone();
                            }
                            if let Ok(parsed) = next_origin.parse::<tauri::Url>() {
                                if let Some(win) = app_handle.get_webview_window("main") {
                                    let _ = win.navigate(parsed);
                                }
                            }
                            append_log(&log_file, &format!("[hot-update] 无感重载完成 → {next_origin}"));
                        }
                        Err(err) => {
                            append_log(&log_file, &format!("[hot-update] 重载失败：{err}"));
                        }
                    }
                }
            });

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("启动 ArchAI Studio 桌面壳失败");

    app.run(move |_app_handle, event| {
        if let RunEvent::Exit = event {
            let lf = exit_log.lock().ok().and_then(|g| g.clone());
            stop_child(&exit_child, lf.as_deref());
        }
    });
}
