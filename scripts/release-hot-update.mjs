// ArchAI Studio 一键全链路热更新发布脚本（方案 A）：
//   1. 编译前后端并打单文件 bundle.cjs（传 --skip-build 可跳过）
//   2. 生成几 MB 的 docs/downloads/hot-update-<ver>.zip.gz 并同步写入 docs/latest.json
//   3. 按本机 .env.deploy 配置直接上传到线上服务器 / Cloudflare Pages / 自定义目标
//   4. 自动请求线上 latest.json 与热更包 HEAD，确认版本号、SHA-256 与 200 可下载
//
// 用法：
//   npm run release:hot
//   npm run release:hot -- --version 1.3.2 --notes "优化工作台 UI 分布"
//   npm run release:hot -- --skip-build --version 1.3.1   # 直接发布刚打好的包
import { execFileSync, execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(repoRoot, '.env.deploy');
const latestPath = path.join(repoRoot, 'docs/latest.json');
const rootPkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));

function parseArgs(argv) {
  const out = { flags: new Set() };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--skip-build' || token === '--dry-run' || token === '--no-verify') {
      out.flags.add(token.slice(2));
    } else if (token.startsWith('--') && i + 1 < argv.length) {
      out[token.slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return out;
}

function loadDeployEnv(file) {
  const env = {};
  if (!existsSync(file)) return env;
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    env[key] = val;
  }
  return env;
}

function bumpPatch(ver) {
  const parts = String(ver || '1.3.0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  while (parts.length < 3) parts.push(0);
  parts[2] += 1;
  return `${parts[0]}.${parts[1]}.${parts[2]}`;
}

function expandHome(p) {
  if (!p) return p;
  return p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p;
}

function runInherit(cmd, args = []) {
  execFileSync(cmd, args, { cwd: repoRoot, stdio: 'inherit' });
}

const args = parseArgs(process.argv.slice(2));
const deployEnv = { ...loadDeployEnv(envPath), ...process.env };
const latestBefore = existsSync(latestPath) ? JSON.parse(readFileSync(latestPath, 'utf8')) : {};
const currentHotVer = latestBefore?.hotUpdate?.version || rootPkg.version || '1.3.0';
const version = String(
  args.version || (args.flags.has('skip-build') ? currentHotVer : bumpPatch(currentHotVer)),
).replace(/^v/i, '');
const minShell = String(
  args['min-shell'] || latestBefore?.hotUpdate?.minShellVersion || rootPkg.version || '1.3.0',
).replace(/^v/i, '');
const notes = String(args.notes || `v${version} 热更新包（免重新打包安装）`);

if (!existsSync(envPath) && !deployEnv.DEPLOY_SSH_TARGET && !deployEnv.DEPLOY_COMMAND && !deployEnv.CF_PAGES_PROJECT) {
  console.error('\n缺少本机部署配置 .env.deploy！请先执行一次初始化：');
  console.error('  cp .env.deploy.example .env.deploy');
  console.error('然后填入服务器地址（DEPLOY_SSH_TARGET / DEPLOY_REMOTE_DIR）或 Cloudflare/自定义命令。\n');
  process.exit(1);
}

// 1. 构建前后端 + 热更包
if (!args.flags.has('skip-build')) {
  console.log(`\n[1/4] 编译前后端并打包热更包 v${version}（minShell=${minShell}）...`);
  runInherit('npm', ['run', 'build']);
  runInherit('npm', ['run', 'bundle:api']);
  runInherit('node', [
    'scripts/build-hot-update.mjs',
    '--version',
    version,
    '--min-shell',
    minShell,
    '--notes',
    notes,
  ]);
} else {
  console.log(`\n[1/4] 跳过编译，直接发布已构建的热更包 v${version}...`);
}

const latestAfter = JSON.parse(readFileSync(latestPath, 'utf8'));
const hotInfo = latestAfter.hotUpdate;
if (!hotInfo || !hotInfo.name || !hotInfo.sha256) {
  console.error('docs/latest.json 中缺少 hotUpdate 信息，请去掉 --skip-build 重新构建。');
  process.exit(1);
}

const hotFile = path.join(repoRoot, 'docs/downloads', hotInfo.name);
if (!existsSync(hotFile)) {
  console.error(`找不到热更包文件：${hotFile}`);
  process.exit(1);
}

const mode = (deployEnv.DEPLOY_MODE || 'ssh').trim().toLowerCase();
console.log(`\n[2/4] 上传热更包（${hotInfo.name}，${(hotInfo.size / 1024 / 1024).toFixed(2)} MB）与 latest.json [mode=${mode}]...`);

if (args.flags.has('dry-run')) {
  console.log('[dry-run] 跳过上传，目标文件：', hotFile, '与', latestPath);
} else if (mode === 'ssh') {
  const target = (deployEnv.DEPLOY_SSH_TARGET || '').trim();
  const remoteDir = (deployEnv.DEPLOY_REMOTE_DIR || '').trim().replace(/\/+$/, '');
  const port = String(deployEnv.DEPLOY_SSH_PORT || '22').trim();
  const key = expandHome((deployEnv.DEPLOY_SSH_KEY || '').trim());
  if (!target || !remoteDir || target.includes('your-server-ip')) {
    console.error('请在 .env.deploy 中填写正确的 DEPLOY_SSH_TARGET 和 DEPLOY_REMOTE_DIR。');
    process.exit(1);
  }
  const sshArgs = ['-p', port, '-o', 'BatchMode=yes'];
  const scpArgs = ['-P', port, '-o', 'BatchMode=yes'];
  if (key) {
    sshArgs.push('-i', key);
    scpArgs.push('-i', key);
  }
  // 确保远端 downloads 目录存在，先传大包再覆盖 latest.json（原子顺序，避免客户端先看到清单却 404）
  runInherit('ssh', [...sshArgs, target, `mkdir -p "${remoteDir}/downloads"`]);
  runInherit('scp', [...scpArgs, hotFile, `${target}:${remoteDir}/downloads/${hotInfo.name}`]);
  runInherit('scp', [...scpArgs, latestPath, `${target}:${remoteDir}/latest.json`]);
  // scp 会保留本地文件权限（latest.json 是 600，nginx 读不到），统一改为 644 并交还给 Web 服务用户
  runInherit('ssh', [
    ...sshArgs,
    target,
    `chmod 644 "${remoteDir}/latest.json" "${remoteDir}/downloads/${hotInfo.name}" && (chown www-data:www-data "${remoteDir}/latest.json" "${remoteDir}/downloads/${hotInfo.name}" 2>/dev/null || true)`,
  ]);
} else if (mode === 'cloudflare-pages') {
  const project = (deployEnv.CF_PAGES_PROJECT || '').trim();
  if (!project) {
    console.error('请在 .env.deploy 中填写 CF_PAGES_PROJECT。');
    process.exit(1);
  }
  runInherit('npx', ['wrangler', 'pages', 'deploy', 'docs', '--project-name', project]);
} else if (mode === 'command') {
  const template = (deployEnv.DEPLOY_COMMAND || '').trim();
  if (!template) {
    console.error('请在 .env.deploy 中填写 DEPLOY_COMMAND。');
    process.exit(1);
  }
  const resolved = template
    .replaceAll('{HOT_FILE}', hotFile)
    .replaceAll('{HOT_NAME}', hotInfo.name)
    .replaceAll('{LATEST_JSON}', latestPath);
  execSync(resolved, { cwd: repoRoot, stdio: 'inherit' });
} else {
  console.error(`不支持的 DEPLOY_MODE：${mode}（可选 ssh / cloudflare-pages / command）`);
  process.exit(1);
}

// 3. 线上自检
if (!args.flags.has('dry-run') && !args.flags.has('no-verify')) {
  const baseOrigin = String(
    deployEnv.DEPLOY_VERIFY_URL || latestAfter.pageUrl || latestAfter.url || '',
  ).replace(/\/+$/, '');
  if (baseOrigin) {
    // 可选 DEPLOY_VERIFY_IP：本机 DNS 被代理/污染时用 curl --resolve 直连源站校验
    const verifyIp = (deployEnv.DEPLOY_VERIFY_IP || '').trim();
    const resolveArgs = (url) => {
      if (!verifyIp) return [];
      const u = new URL(url);
      const up = u.port || (u.protocol === 'https:' ? '443' : '80');
      return ['--resolve', `${u.hostname}:${up}:${verifyIp}`];
    };
    const latestUrl = `${baseOrigin}/latest.json?t=${Date.now()}`;
    console.log(
      `\n[3/4] 校验线上 ${baseOrigin}/latest.json 与热更包可访问性...${verifyIp ? `（--resolve 源站 ${verifyIp}）` : ''}`,
    );
    let remoteLatest;
    if (verifyIp) {
      const body = execFileSync('curl', ['-sS', '-m', '30', ...resolveArgs(latestUrl), latestUrl], {
        encoding: 'utf8',
      });
      remoteLatest = JSON.parse(body);
    } else {
      const latestRes = await fetch(latestUrl);
      if (!latestRes.ok) {
        throw new Error(`线上 latest.json 返回 HTTP ${latestRes.status}`);
      }
      remoteLatest = await latestRes.json();
    }
    const remoteHot = remoteLatest?.hotUpdate;
    if (!remoteHot || remoteHot.version !== hotInfo.version || remoteHot.sha256 !== hotInfo.sha256) {
      throw new Error(
        `线上 latest.json 校验不一致：期望 v${hotInfo.version} (${hotInfo.sha256.slice(0, 10)})，` +
          `实际 v${remoteHot?.version || '无'} (${String(remoteHot?.sha256 || '').slice(0, 10)})。若前面有 CDN 缓存请稍等 10 秒重试。`,
      );
    }
    if (verifyIp) {
      const code = execFileSync(
        'curl',
        ['-sS', '-m', '30', '-o', '/dev/null', '-w', '%{http_code}', '-I', ...resolveArgs(remoteHot.url), remoteHot.url],
        { encoding: 'utf8' },
      ).trim();
      if (code !== '200') {
        throw new Error(`热更包地址不可下载（HTTP ${code}）：${remoteHot.url}`);
      }
    } else {
      const headRes = await fetch(remoteHot.url, { method: 'HEAD' });
      if (!headRes.ok) {
        throw new Error(`热更包地址不可下载（HTTP ${headRes.status}）：${remoteHot.url}`);
      }
    }
    console.log(`[4/4] 线上校验通过！v${remoteHot.version} 已就绪（HTTP 200），现在可以直接去软件里点「检查更新 → 一键热更新」了。`);
  }
} else {
  console.log('\n[4/4] 完成。');
}
