// macOS 无 AppleScript 依赖的 DMG 打包脚本：
// Tauri 自带的 bundle_dmg.sh 依赖 Finder AppleScript 排图标，在无头/后台会话会报 -1712 超时。
// 用 hdiutil 直接打包 app + /Applications 软链，稳定且可复跑。
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'darwin') {
  console.log('[pack-dmg] 非 macOS 平台，跳过 DMG 打包');
  process.exit(0);
}

const tauriDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(tauriDir, '..');
const { version = '0.0.0' } = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
const arch = process.arch === 'arm64' ? 'aarch64' : process.arch;

const macosDir = path.join(tauriDir, 'src-tauri', 'target', 'release', 'bundle', 'macos');
const appPath = path.join(macosDir, 'ArchAI Studio.app');
if (!existsSync(appPath)) {
  console.error(`找不到 ${appPath}，请先运行 tauri build --bundles app`);
  process.exit(1);
}

// 清理 Tauri 默认 bundle_dmg.sh 失败时可能遗留的临时 rw.*.dmg
for (const entry of readdirSync(macosDir)) {
  if (entry.startsWith('rw.') && entry.endsWith('.dmg')) {
    rmSync(path.join(macosDir, entry), { force: true });
  }
}

const dmgDir = path.join(tauriDir, 'src-tauri', 'target', 'release', 'bundle', 'dmg');
mkdirSync(dmgDir, { recursive: true });
const outDmg = path.join(dmgDir, `ArchAI Studio_${version}_${arch}.dmg`);
rmSync(outDmg, { force: true });

const staging = path.join(os.tmpdir(), `archai-dmg-stage-${Date.now()}`);
mkdirSync(staging, { recursive: true });
try {
  execFileSync('cp', ['-R', appPath, path.join(staging, 'ArchAI Studio.app')], { stdio: 'inherit' });
  symlinkSync('/Applications', path.join(staging, 'Applications'));
  execFileSync(
    'hdiutil',
    ['create', '-volname', 'ArchAI Studio', '-srcfolder', staging, '-ov', '-format', 'UDZO', outDmg],
    { stdio: 'inherit' },
  );
  console.log(`[pack-dmg] ready → ${path.relative(repoRoot, outDmg)}`);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
