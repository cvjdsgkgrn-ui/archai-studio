// Electron 主进程：把 archai 的本地服务拉起来，再用窗口装前端。
// 数据落在系统的用户数据目录，不写进 app 包（包里的东西更新即丢、且可能只读）。
import { app, BrowserWindow, Menu, shell, dialog } from 'electron';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// 服务端与前端随包发在 Resources/ 下；开发时就在仓库根。
const root = app.isPackaged ? process.resourcesPath : path.resolve(import.meta.dirname, '..');
const dataDir = path.join(app.getPath('userData'), 'data');

process.env.ARCHAI_DATA_DIR = dataDir;
process.env.ARCHAI_HOST = '127.0.0.1';

function freePort() {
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
  return { server, url: `http://127.0.0.1:${port}` };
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
        await smokeCheck(url);
        app.quit();
        return;
      }
      await createWindow(url);
      if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
    } catch (err) {
      dialog.showErrorBox('启动失败', `${err?.message || err}\n\n数据目录：${dataDir}`);
      app.quit();
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}