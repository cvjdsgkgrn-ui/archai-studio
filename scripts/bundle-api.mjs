// 把 API 打成单文件，供桌面壳 fork。
//
// 为什么需要：electron-builder 的 asar 里只有 main.mjs 与 package.json，
// extraResources 只搬 packages/*/dist —— 没有 node_modules。
// 直接 fork 未打包的 dist/main.js 会 ERR_MODULE_NOT_FOUND（reflect-metadata 等）。
//
// 例外只有一个：better-sqlite3 带 .node 原生模块，不能进 bundle。
// 它的 lib/binding.js 用 __dirname 找 ../prebuilds，一旦打进单文件就找不到，
// 所以保持 external，由 desktop/package.json 的 extraResources 单独搬过去。
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entry = path.join(repoRoot, 'packages/api/dist/main.js');
const outfile = path.join(repoRoot, 'packages/api/dist/bundle.cjs');

await build({
  entryPoints: [entry],
  bundle: true,
  platform: 'node',
  target: 'node22',
  // CJS：Nest 内部大量动态 require('stream')，ESM 输出会在运行时报错。
  format: 'cjs',
  outfile,
  logLevel: 'warning',
  external: [
    'better-sqlite3',
    'electron',
    // Nest 的可选适配器，源码里是 try/catch 的动态 require，没装就不该被打进来
    '@nestjs/microservices',
    '@nestjs/microservices/*',
    '@nestjs/websockets',
    '@nestjs/websockets/*',
    '@nestjs/platform-express',
    '@fastify/view',
    'class-transformer',
    'class-validator',
  ],
});

console.log('bundled →', path.relative(repoRoot, outfile));
