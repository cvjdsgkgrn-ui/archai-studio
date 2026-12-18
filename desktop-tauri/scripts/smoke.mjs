// 无头冒烟自检：拉起已编译的 Tauri 二进制（ARCHAI_SMOKE=1），
// 验证本地后端启动、/api/v1/health 与首页 HTML 正常返回后立即退出。
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const tauriDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targetArg = process.argv.find((arg) => arg.startsWith('--target='))?.slice('--target='.length);
const exeName = process.platform === 'win32' ? 'archai-studio-desktop.exe' : 'archai-studio-desktop';
const targetedReleaseBin = targetArg
  ? path.join(tauriDir, 'src-tauri', 'target', targetArg, 'release', exeName)
  : null;
const releaseBin = path.join(tauriDir, 'src-tauri', 'target', 'release', exeName);
const debugBin = path.join(tauriDir, 'src-tauri', 'target', 'debug', exeName);
const appBin = path.join(
  tauriDir,
  'src-tauri',
  'target',
  'release',
  'bundle',
  'macos',
  'ArchAI Studio.app',
  'Contents',
  'MacOS',
  'archai-studio-desktop',
);

const bin = [targetedReleaseBin, appBin, releaseBin, debugBin].find((p) => p && existsSync(p));
if (!bin) {
  console.error('找不到 Tauri 构建产物，请先运行 npm run build 或 cargo build');
  process.exit(1);
}

const dataDir = path.join(os.tmpdir(), `archai-tauri-smoke-${Date.now()}`);
mkdirSync(dataDir, { recursive: true });

try {
  execFileSync(bin, [], {
    stdio: 'inherit',
    env: {
      ...process.env,
      ARCHAI_SMOKE: '1',
      ARCHAI_DATA_DIR: dataDir,
    },
  });
  const report = path.join(dataDir, 'smoke.txt');
  const text = existsSync(report) ? readFileSync(report, 'utf8').trim() : '';
  console.log('smoke report:', text);
  if (!text.startsWith('ok ')) {
    process.exitCode = 1;
  }
} catch (err) {
  const desktopLog = path.join(dataDir, 'logs', 'desktop.log');
  if (existsSync(desktopLog)) {
    console.error('--- desktop.log ---');
    console.error(readFileSync(desktopLog, 'utf8'));
  }
  throw err;
} finally {
  rmSync(dataDir, { recursive: true, force: true });
}
