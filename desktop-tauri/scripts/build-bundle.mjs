// 跨平台 Tauri 打包入口：
// - macOS：先编 .app，再用 hdiutil 打 .dmg（避免无头环境下 Finder AppleScript -1712 超时）
// - Windows：支持 x64 与 arm64（--target / --arch），编译 NSIS 安装包
// - Linux：使用 Tauri 默认产物
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const tauriDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tauriBin = path.join(
  tauriDir,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'tauri.cmd' : 'tauri',
);

const targetArg = process.argv.find((arg) => arg.startsWith('--target='))?.slice('--target='.length);
const archArg = process.argv.find((arg) => arg.startsWith('--arch='))?.slice('--arch='.length);
const inferredArch = targetArg?.startsWith('aarch64-')
  ? 'arm64'
  : targetArg?.startsWith('x86_64-')
    ? 'x64'
    : undefined;
const targetArch = (archArg || inferredArch || process.env.ARCHAI_TARGET_ARCH || process.arch).toLowerCase();

const prepareArgs = [path.join(tauriDir, 'scripts', 'prepare-resources.mjs'), '--build', `--arch=${targetArch}`];
execFileSync(process.execPath, prepareArgs, {
  cwd: tauriDir,
  stdio: 'inherit',
  env: { ...process.env, ARCHAI_TARGET_ARCH: targetArch },
});

const targetFlags = targetArg ? ['--target', targetArg] : [];

if (process.platform === 'darwin') {
  execFileSync(tauriBin, ['build', '--bundles', 'app', ...targetFlags], { cwd: tauriDir, stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(tauriDir, 'scripts', 'pack-dmg.mjs')], {
    cwd: tauriDir,
    stdio: 'inherit',
  });
} else if (process.platform === 'win32') {
  execFileSync('cmd.exe', ['/c', tauriBin, 'build', '--bundles', 'nsis', ...targetFlags], {
    cwd: tauriDir,
    stdio: 'inherit',
  });
} else {
  execFileSync(tauriBin, ['build', ...targetFlags], { cwd: tauriDir, stdio: 'inherit' });
}
