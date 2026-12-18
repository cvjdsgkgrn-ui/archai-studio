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

fn timestamp_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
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
    log_file: &Path,
) -> Result<(Child, u16), String> {
    let port = free_port()?;
    let node_name = if cfg!(windows) { "node.exe" } else { "node" };
    let node_bin = resources_root.join("bin").join(node_name);
    let bundle_cjs = resources_root.join("packages/api/dist/bundle.cjs");
    let client_dir = resources_root.join("packages/web/dist");
    let node_modules = resources_root.join("node_modules");

    let mut cmd = Command::new(&node_bin);
    cmd.arg(&bundle_cjs)
        .current_dir(resources_root)
        .env("ARCHAI_PORT", port.to_string())
        .env("ARCHAI_HOST", "127.0.0.1")
        .env("ARCHAI_DATA_DIR", data_dir)
        .env("ARCHAI_CLIENT_DIR", &client_dir)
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

fn create_main_window(app: &tauri::App, port: u16, log_file: PathBuf) -> Result<(), String> {
    let origin = format!("http://127.0.0.1:{port}");
    let url: tauri::Url = origin
        .parse()
        .map_err(|e| format!("解析本地服务地址失败：{e}"))?;

    #[cfg(target_os = "macos")]
    let init_script =
        "window.__ARCHAI_DESKTOP__ = { platform: 'darwin', titlebarInset: true };";
    #[cfg(not(target_os = "macos"))]
    let init_script =
        "window.__ARCHAI_DESKTOP__ = { platform: 'desktop', titlebarInset: false };";

    let nav_origin = origin.clone();
    let new_win_origin = origin;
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
            if s.starts_with(&nav_origin) {
                return true;
            }
            open_external(s);
            false
        })
        .on_new_window(move |target, _features| {
            let s = target.as_str();
            if s.starts_with(&new_win_origin) {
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

    let setup_child = child_holder.clone();
    let setup_log = log_holder.clone();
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
            let log_file = data_dir.join("logs/desktop.log");
            if let Ok(mut g) = setup_log.lock() {
                *g = Some(log_file.clone());
            }

            let resources_root = resolve_resources_root(app)?;
            append_log(
                &log_file,
                &format!(
                    "[boot] resources={} data={}",
                    resources_root.display(),
                    data_dir.display()
                ),
            );

            let (mut child, port) = spawn_api(&resources_root, &data_dir, &log_file)?;
            if let Err(err) = wait_healthy(port, &mut child, &log_file) {
                append_log(&log_file, &format!("[boot] {err}"));
                let _ = child.kill();
                let _ = child.wait();
                return Err(err.into());
            }

            let url = format!("http://127.0.0.1:{port}");
            let server_info = serde_json::json!({
                "url": url,
                "pid": child.id(),
                "shell": "tauri",
                "at": timestamp_secs(),
            });
            let _ = fs::write(
                data_dir.join("server-info.json"),
                serde_json::to_string_pretty(&server_info).unwrap_or_default(),
            );

            if let Ok(mut g) = setup_child.lock() {
                *g = Some(child);
            }

            if env::var("ARCHAI_SMOKE").as_deref() == Ok("1") {
                let code = smoke_check(port, &data_dir, &log_file);
                stop_child(&setup_child, Some(&log_file));
                std::process::exit(code);
            }

            create_main_window(app, port, log_file)?;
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
