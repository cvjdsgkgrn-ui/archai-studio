// Electron 主进程：把 archai 的本地服务拉起来，再用窗口装前端。
// 数据落在系统的用户数据目录，不写进 app 包（包里的东西更新即丢、且可能只读）。
//
// 本文件是 CommonJS（.cjs），不是 ESM。
// 为什么：electron 包（45.x）是 CJS，package.json 没有 exports 字段、也没有
// ESM 入口。在 "type": "module" 的包里 import 它只会拿到 undefined ——
//   import { BrowserWindow } from 'electron'  → does not provide an export named
//   import electron from 'electron'           → app 是 undefined
// 两种写法都让主进程在第一行就死：打包后双击没反应、日志为空、端口不监听。
// Electron 见到 .cjs 就按 CJS 加载，所以这里用 require。
const { app, BrowserWindow, Menu, shell, dialog } = require('electron');

const net = require('node:net');
const path = require('node:path');
const { appendFileSync, existsSync, mkdirSync, renameSync, statSync, writeFileSync } = require('node:fs');
const { fork } = require('node:child_process');

// 服务端与前端随包发在 Resources/ 下；开发时就在仓库根。
const root = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '..');
const dataDir = path.join(app.getPath('userData'), 'data');

process.env.ARCHAI_DATA_DIR = dataDir;
process.env.ARCHAI_HOST = '127.0.0.1';

// 界面出问题时用户只能截图，日志是我们唯一能拿到的现场。
// 桌面版没有终端，console 输出等于扔掉 —— 所以落到数据目录里。
const logDir = path.join(dataDir, 'logs');
const logFile = path.join(logDir, 'desktop.log');
const LOG_MAX = 2 * 1024 * 1024;
function log(line) {
  const text = `${new Date().toISOString()} ${line}\n`;
  try {
    mkdirSync(logDir, { recursive: true });
    try {
      const st = statSync(logFile);
      if (st.size > LOG_MAX) {
        renameSync(logFile, logFile + '.1');
      }
    } catch { /* 日志还没生成或轮转失败都不能影响写入 */ }
    appendFileSync(logFile, text, 'utf8');
  } catch { /* 写不进去也不能影响启动 */ }
}

process.on('uncaughtException', (err) => log(`[uncaught] ${err?.stack || err}`));
process.on('unhandledRejection', (err) => log(`[unhandled] ${err?.stack || err}`));

function isFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', () => resolve(false));
    srv.listen(port, '127.0.0.1', () => srv.close(() => resolve(true)));
  });
}

// 端口必须尽量固定。
// 每次启动换端口，浏览器看到的 origin（http://127.0.0.1:端口）就变了 ——
// localStorage 是按 origin 隔离的，主题、上次停留的阶段每次重启都会丢。
// 也不能写死一个：源码版和桌面版同时开着会撞。所以先试固定段，占满才随机。
const PORT_PREFERENCE = [4399, 4400, 4401, 4402, 4403, 4404];

async function freePort() {
  for (const port of PORT_PREFERENCE) {
    // 已被别的进程占着（比如用户自己开的 npm start）就往下试
    // eslint-disable-next-line no-await-in-loop
    if (await isFree(port)) return port;
  }
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

// 后端起在子进程里，不是主进程里 import。
// 原因有三：
//   1. Nest 的 DI 在 Electron 主进程里初始化一旦失败，整个 app 直接崩，
//      用户看到的是"闪一下就没了"，连日志都来不及落盘。
//   2. 主进程 import 会让 API 与窗口共享事件循环：一个循环里的长任务会让界面卡。
//   3. 退出时要能干净地杀掉服务、释放端口。fork 出来的子进程有明确的 pid。
async function boot() {
  const port = await freePort();
  // 打包后优先 fork 单文件 bundle：asar 与 extraResources 里都没有 node_modules，
  // 直接跑 dist/main.js 会 ERR_MODULE_NOT_FOUND（reflect-metadata 等一堆运行时依赖）。
  // bundle 由 scripts/bundle-api.mjs 生成，只把 better-sqlite3 留作外部依赖。
  // 源码开发态没有 bundle 时回落到 dist/main.js —— 那种情况下 node_modules 就在仓库里。
  const bundled = path.join(root, 'packages', 'api', 'dist', 'bundle.cjs');
  const plain = path.join(root, 'packages', 'api', 'dist', 'main.js');
  const entry = existsSync(bundled) ? bundled : plain;
  if (!existsSync(entry)) {
    throw new Error(
      `找不到后端构建产物：${bundled} / ${plain}\n打包前需要先跑 npm run build && node scripts/bundle-api.mjs。`,
    );
  }

  const child = fork(entry, [], {
    cwd: root,
    env: {
      ...process.env,
      ARCHAI_PORT: String(port),
      ARCHAI_HOST: '127.0.0.1',
      ARCHAI_DATA_DIR: dataDir,
      // 前端产物由 API 自己托管（mountStatic 读 packages/web/dist），
      // 所以这里不另起静态服务器，只有一个端口，也就只有一个 origin。
      ARCHAI_CLIENT_DIR: path.join(root, 'packages', 'web', 'dist'),
      // 子进程里不要自动开 dev 工具
      NODE_ENV: 'production',
    },
    // Electron 里的 fork 强制要求带 ipc 通道（ERR_CHILD_PROCESS_IPC_REQUIRED）。
    // 我们不用它通信，但必须开：这是 Electron 对 fork 的硬约束，不是可选优化。
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });

  // 子进程的输出是唯一的现场：转进日志文件，用户报「启动失败」时能查。
  child.stdout?.on('data', (buf) => log(`[api] ${String(buf).trimEnd()}`));
  child.stderr?.on('data', (buf) => log(`[api:err] ${String(buf).trimEnd()}`));
  child.on('exit', (code, signal) => log(`[api] exit code=${code} signal=${signal}`));

  const url = `http://127.0.0.1:${port}`;
  await waitHealthy(url, child);
  try {
    writeFileSync(
      path.join(dataDir, 'server-info.json'),
      JSON.stringify({ url, pid: child.pid, at: new Date().toISOString() }, null, 2),
    );
  } catch { /* 记不下来不影响启动 */ }
  return { child, url };
}

/**
 * 等后端真的能响应，而不是等固定秒数。
 *
 * 固定 sleep 在慢机器上会误判（服务还没起来就判失败），
 * 在快机器上白等。轮询健康检查既准又快。
 */
async function waitHealthy(url, child) {
  const deadline = Date.now() + 30_000;
  let lastError = '';
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`后端进程已退出（code=${child.exitCode}）\n日志：${logFile}`);
    }
    try {
      const res = await fetch(`${url}/api/v1/health`);
      if (res.ok) return;
      lastError = `health ${res.status}`;
    } catch (err) {
      lastError = err?.message || String(err);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`后端 30 秒内没有就绪（${lastError}）\n日志：${logFile}`);
}

// ARCHAI_SMOKE=1：不建窗口，只把服务拉起来、验证首页与接口能通，然后退出。
// 打包前的自检靠它，不用人盯着窗口。
const SMOKE = process.env.ARCHAI_SMOKE === '1';

async function smokeCheck(url) {
  const health = await fetch(`${url}/api/v1/health`);
  const index = await fetch(url);
  const html = await index.text();
  console.log(`smoke: health=${health.status} index=${index.status} html=${html.length}B`);
  if (!health.ok || !index.ok || !html.includes('ArchAI Studio')) {
    throw new Error('服务起来了但内容不对');
  }
  return html.length;
}

// 冒烟检查失败时，把原因写清楚再退出：打包机上看不到窗口，只能看输出。
async function smoke(url) {
  // Electron 的 app.quit() 会吞掉 stdout，打包机上看不到 console.log。
  // 所以结果同时写进数据目录里的一行文件，脚本读那个文件判定。
  const report = path.join(dataDir, 'smoke.txt');
  let line;
  try {
    const bytes = await smokeCheck(url);
    line = `ok ${bytes}B ${url}`;
    log('[smoke] ok');
  } catch (err) {
    line = `fail ${err?.message || err}`;
    log(`[smoke] failed: ${err?.stack || err}`);
    console.error('smoke failed:', err?.message || err);
  }
  try {
    writeFileSync(report, line + '\n', 'utf8');
  } catch { /* 写不进去就看日志 */ }
  return line.startsWith('ok ') ? 0 : 1;
}

async function createWindow(url) {
  const win = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 1024,
    minHeight: 700,
    title: 'ArchAI Studio',
    // 与 packages/web/src/styles.css 的 --color-canvas 保持一致：
    // 窗口底色在首帧渲染前就显示，不一致会闪一下别的颜色。
    backgroundColor: '#f2efe6',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    // hiddenInset 把 macOS 的红绿灯浮在内容上（约左上 78×28px）。
    // 把这个事实告诉前端：它据此给左侧轨道留安全区，否则品牌按钮会被盖住。
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: [
        `--archai-desktop=1`,
        `--archai-platform=${process.platform}`,
        ...(process.platform === 'darwin' ? ['--archai-titlebar-inset=1'] : []),
      ],
    },
  });
  // 外链走系统浏览器：应用内的窗口只装自己的工作台。
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    shell.openExternal(target);
    return { action: 'deny' };
  });
  // 页面内的普通链接（<a href>）也会触发导航：只放行本地服务地址，
  // 其余一律交给系统浏览器。否则点一个外链就把工作台换成网页，回不去。
  win.webContents.on('will-navigate', (event, target) => {
    if (target.startsWith(url)) return;
    event.preventDefault();
    shell.openExternal(target);
  });
  await win.loadURL(url);
  return win;
}

// 子进程必须跟着主进程一起死：否则下次启动会撞端口，
// 而用户看到的是"换个端口就正常了"，很难联想到上次没退干净。
let apiChild = null;

function stopApi() {
  if (!apiChild || apiChild.killed) return;
  log('[api] 主进程退出，关闭后端');
  try {
    apiChild.kill('SIGTERM');
  } catch { /* 已经没了 */ }
  apiChild = null;
}

app.on('before-quit', stopApi);
process.on('exit', stopApi);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      const { child, url } = await boot();
      apiChild = child;
      if (SMOKE) {
        process.exitCode = await smoke(url);
        app.quit();
        return;
      }
      await createWindow(url);
      if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
    } catch (err) {
      log(`[boot] ${err?.stack || err}`);
      dialog.showErrorBox('启动失败', `${err?.message || err}\n\n数据目录：${dataDir}\n日志：${logFile}`);
      app.quit();
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}