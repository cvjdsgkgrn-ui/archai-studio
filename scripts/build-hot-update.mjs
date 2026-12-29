// 一键构建免重装热更新包（OTA 增量包）：
//   1. 打包 packages/api/dist/bundle.cjs + packages/web/dist/** + manifest.json
//   2. 使用 @archai/core 内置 buildZip + Node 原生 gzip 压缩，零第三方依赖
//   3. 输出到 docs/downloads/hot-update-<version>.zip.gz
//   4. 自动写入 docs/latest.json 的 hotUpdate 字段（保留原有全量安装包信息）
//
// 用法：
//   npm run build:hot-update
//   可选参数：--version 1.3.1 --min-shell 1.3.0 --notes "修复头像菜单遮挡与模型扫描"
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { buildZip } from '../packages/core/dist/export/zip.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rootPkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--') && i + 1 < argv.length) {
      out[token.slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const version = String(args.version || rootPkg.version || '1.3.0').replace(/^v/i, '');
const minShellVersion = String(args['min-shell'] || rootPkg.version || '1.3.0').replace(/^v/i, '');
const notes = String(args.notes || `v${version} 热更新包（免重新打包安装）`);

const apiBundle = path.join(repoRoot, 'packages/api/dist/bundle.cjs');
const webDist = path.join(repoRoot, 'packages/web/dist');
if (!existsSync(apiBundle)) {
  console.error('缺少后端单文件产物：', apiBundle);
  console.error('请先运行：npm run build && node scripts/bundle-api.mjs');
  process.exit(1);
}
if (!existsSync(path.join(webDist, 'index.html'))) {
  console.error('缺少前端构建产物：', webDist);
  console.error('请先运行：npm run build');
  process.exit(1);
}

function collectFiles(dir, prefix, list) {
  for (const name of readdirSync(dir)) {
    if (name === '.DS_Store') continue;
    const full = path.join(dir, name);
    const st = statSync(full);
    const rel = `${prefix}/${name}`;
    if (st.isDirectory()) {
      collectFiles(full, rel, list);
    } else {
      list.push({ name: rel, data: readFileSync(full) });
    }
  }
}

const files = [
  {
    name: 'manifest.json',
    data: JSON.stringify(
      { version, minShellVersion, builtAt: new Date().toISOString(), notes },
      null,
      2,
    ),
  },
  { name: 'bundle.cjs', data: readFileSync(apiBundle) },
];
collectFiles(webDist, 'web', files);

const rawZip = buildZip(files);
const gzBytes = gzipSync(rawZip, { level: 9 });
const sha256 = createHash('sha256').update(gzBytes).digest('hex');

const fileName = `hot-update-${version}.zip.gz`;
const downloadsDir = path.join(repoRoot, 'docs/downloads');
mkdirSync(downloadsDir, { recursive: true });
const outFile = path.join(downloadsDir, fileName);
writeFileSync(outFile, gzBytes);

const latestPath = path.join(repoRoot, 'docs/latest.json');
if (existsSync(latestPath)) {
  const latest = JSON.parse(readFileSync(latestPath, 'utf8'));
  const baseOrigin = String(latest.pageUrl || latest.url || '').replace(/\/+$/, '');
  const downloadUrl = baseOrigin
    ? `${baseOrigin}/downloads/${encodeURIComponent(fileName)}`
    : `downloads/${encodeURIComponent(fileName)}`;
  latest.hotUpdate = {
    version,
    minShellVersion,
    name: fileName,
    size: gzBytes.byteLength,
    sha256,
    url: downloadUrl,
    notes,
    publishedAt: new Date().toISOString(),
  };
  writeFileSync(latestPath, `${JSON.stringify(latest, null, 2)}\n`, 'utf8');
}

console.log(`hot-update ready → ${path.relative(repoRoot, outFile)}`);
console.log(`version=${version}  minShell=${minShellVersion}  files=${files.length}  size=${(gzBytes.byteLength / 1024 / 1024).toFixed(2)} MB`);
console.log(`sha256=${sha256}`);
