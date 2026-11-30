// Electron 主进程：把 archai 的本地服务拉起来，再用窗口装前端。
// 数据落在系统的用户数据目录，不写进 app 包（包里的东西更新即丢、且可能只读）。
import { app, BrowserWindow, Menu, shell, dialog } from 'electron';
import net from 'node:net';
import path from 'node:path';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// 服务端与前端随包发在 Resources/ 下；开发时就在仓库根。
const root = app.isPackaged ? process.resourcesPath : path.resolve(import.meta.dirname, '..');
const dataDir = path.join(app.getPath('userData'), 'data');

process.env.ARCHAI_DATA_DIR = dataDir;
process.env.ARCHAI_HOST = '127.0.0.1';

// 界面出问题时用户只能截图，日志是我们唯一能拿到的现场。
// 桌面版没有终端，console 输出等于扔掉 —— 所以落到数据目录里。
const logDir = path.join(dataDir, 'logs');
const logFile = path.join(logDir, 'desktop.log');
function log(line) {
  const text = `${new Date().toISOString()} ${line}\n`;
  try {
    mkdirSync(logDir, { recursive: true });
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

async function boot() {
  const port = await freePort();
  const entry = pathToFileURL(path.join(root, 'server', 'src', 'app.mjs')).href;
  const { startServer } = await import(entry);
  const server = startServer({ port, host: '127.0.0.1' });
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const url = `http://127.0.0.1:${port}`;
  // 记下这次用的端口：用户报「启动失败」时要能看出是不是端口问题，
  // 也方便在浏览器里打开同一个实例（数据是同一份）。
  try {
    writeFileSync(path.join(dataDir, 'server-info.json'), JSON.stringify({ url, pid: process.pid, at: new Date().toISOString() }, null, 2));
  } catch { /* 记不下来不影响启动 */ }
  return { server, url };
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
  try {
    await smokeCheck(url);
    log('[smoke] ok');
    return 0;
  } catch (err) {
    log(`[smoke] failed: ${err?.stack || err}`);
    console.error('smoke failed:', err?.message || err);
    return 1;
  }
}

async function createWindow(url) {
  const win = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 1024,
    minHeight: 700,
    title: 'ArchAI Studio',
    backgroundColor: '#f4f1ea',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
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
      const { url } = await boot();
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