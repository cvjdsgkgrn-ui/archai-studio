// 将 Tauri 运行所需的后端单文件、前端静态产物、原生 SQLite 绑定与 Node 运行时
// 收拢到 src-tauri/resources/，供开发态与打包态统一读取。
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const tauriDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(tauriDir, '..');
const resourcesDir = path.join(tauriDir, 'src-tauri', 'resources');
const cacheDir = path.join(tauriDir, '.cache');

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const forceBuild = process.argv.includes('--build');
const archArg = process.argv.find((arg) => arg.startsWith('--arch='))?.slice('--arch='.length);
const targetArch = (archArg || process.env.ARCHAI_TARGET_ARCH || process.arch).toLowerCase();

function readPeMachine(filePath) {
  const buf = readFileSync(filePath);
  if (buf.length < 0x40 || buf[0] !== 0x4d || buf[1] !== 0x5a) {
    throw new Error(`${filePath} is not a valid PE binary (missing MZ header)`);
  }
  const peOffset = buf.readUInt32LE(0x3c);
  if (buf.length < peOffset + 6 || buf.toString('ascii', peOffset, peOffset + 4) !== 'PE\0\0') {
    throw new Error(`${filePath} is missing PE signature`);
  }
  return buf.readUInt16LE(peOffset + 4);
}

const WIN_PE_MACHINE = {
  x64: 0x8664,
  arm64: 0xaa64,
};

async function stageNodeBinary(dstNode) {
  if (process.platform === 'win32' && targetArch !== process.arch) {
    const expectedMachine = WIN_PE_MACHINE[targetArch];
    if (!expectedMachine) {
      throw new Error(`Unsupported Windows target arch: ${targetArch}`);
    }
    const cachedNode = path.join(cacheDir, `node-${process.version}-win-${targetArch}.exe`);
    if (!existsSync(cachedNode)) {
      mkdirSync(cacheDir, { recursive: true });
      const url = `https://nodejs.org/dist/${process.version}/win-${targetArch}/node.exe`;
      console.log(`[prepare-resources] 下载 Node ${process.version} (${targetArch}): ${url}`);
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
      }
      const bytes = Buffer.from(await res.arrayBuffer());
      writeFileSync(cachedNode, bytes);
    }
    const machine = readPeMachine(cachedNode);
    if (machine !== expectedMachine) {
      throw new Error(`PE arch mismatch for ${cachedNode}: got 0x${machine.toString(16)}, expected 0x${expectedMachine.toString(16)}`);
    }
    cpSync(cachedNode, dstNode);
    return;
  }

  cpSync(process.execPath, dstNode);
  if (process.platform === 'win32') {
    const expectedMachine = WIN_PE_MACHINE[targetArch];
    if (expectedMachine) {
      const machine = readPeMachine(dstNode);
      if (machine !== expectedMachine) {
        throw new Error(`Host Node PE arch mismatch: got 0x${machine.toString(16)}, expected 0x${expectedMachine.toString(16)}`);
      }
    }
  } else {
    chmodSync(dstNode, 0o755);
  }
}

const webDist = path.join(repoRoot, 'packages', 'web', 'dist');
const apiDist = path.join(repoRoot, 'packages', 'api', 'dist');
const apiBundle = path.join(apiDist, 'bundle.cjs');

if (forceBuild || !existsSync(path.join(webDist, 'index.html')) || !existsSync(path.join(apiDist, 'main.js'))) {
  console.log('[prepare-resources] 构建 @archai/core, @archai/api, @archai/web…');
  if (process.platform === 'win32') {
    execFileSync('cmd.exe', ['/c', npmCmd, 'run', 'build'], { cwd: repoRoot, stdio: 'inherit' });
  } else {
    execFileSync(npmCmd, ['run', 'build'], { cwd: repoRoot, stdio: 'inherit' });
  }
}

if (forceBuild || !existsSync(apiBundle)) {
  console.log('[prepare-resources] 生成 packages/api/dist/bundle.cjs…');
  execFileSync(process.execPath, ['scripts/bundle-api.mjs'], { cwd: repoRoot, stdio: 'inherit' });
}

rmSync(resourcesDir, { recursive: true, force: true });
mkdirSync(resourcesDir, { recursive: true });

// 1. package.json：packages/api/src/version.ts 运行时从 cwd 读取版本
const rootPkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
writeFileSync(
  path.join(resourcesDir, 'package.json'),
  JSON.stringify({ name: rootPkg.name ?? 'archai-studio', version: rootPkg.version ?? '0.0.0-dev', private: true }, null, 2) + '\n',
  'utf8',
);

// 2. 后端单文件 bundle
const targetApiDist = path.join(resourcesDir, 'packages', 'api', 'dist');
mkdirSync(targetApiDist, { recursive: true });
cpSync(apiBundle, path.join(targetApiDist, 'bundle.cjs'));

// 3. 前端静态产物
const targetWebDist = path.join(resourcesDir, 'packages', 'web', 'dist');
cpSync(webDist, targetWebDist, { recursive: true });

// 4. better-sqlite3 原生模块（只带 lib + 当前平台 prebuild，保持包体精简）
const srcSqlite = path.join(repoRoot, 'node_modules', 'better-sqlite3');
const dstSqlite = path.join(resourcesDir, 'node_modules', 'better-sqlite3');
mkdirSync(dstSqlite, { recursive: true });
cpSync(path.join(srcSqlite, 'package.json'), path.join(dstSqlite, 'package.json'));
cpSync(path.join(srcSqlite, 'lib'), path.join(dstSqlite, 'lib'), { recursive: true });

const prebuildsDir = path.join(srcSqlite, 'prebuilds');
const targetPrebuilds = path.join(dstSqlite, 'prebuilds');
mkdirSync(targetPrebuilds, { recursive: true });
const prebuildName = `${process.platform}-${targetArch}.node`;
const prebuildFile = path.join(prebuildsDir, prebuildName);
if (targetArch !== process.arch && !existsSync(prebuildFile)) {
  throw new Error(`Missing better-sqlite3 prebuild for ${targetArch}: ${prebuildFile}`);
}
if (process.env.ARCHAI_ALL_PREBUILDS === '1' || !existsSync(prebuildFile)) {
  cpSync(prebuildsDir, targetPrebuilds, { recursive: true });
} else {
  cpSync(prebuildFile, path.join(targetPrebuilds, prebuildName));
}
if (process.platform === 'win32' && existsSync(path.join(targetPrebuilds, prebuildName))) {
  const expectedMachine = WIN_PE_MACHINE[targetArch];
  if (expectedMachine) {
    const machine = readPeMachine(path.join(targetPrebuilds, prebuildName));
    if (machine !== expectedMachine) {
      throw new Error(`Prebuild PE arch mismatch for ${prebuildName}: got 0x${machine.toString(16)}, expected 0x${expectedMachine.toString(16)}`);
    }
  }
}

// 5. Node 运行时（Sidecar）
const binDir = path.join(resourcesDir, 'bin');
mkdirSync(binDir, { recursive: true });
const nodeName = process.platform === 'win32' ? 'node.exe' : 'node';
const dstNode = path.join(binDir, nodeName);
await stageNodeBinary(dstNode);

console.log(`[prepare-resources] ready → ${path.relative(repoRoot, resourcesDir)} (${prebuildName})`);
