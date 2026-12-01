#!/usr/bin/env node
// 清理构建产物。
//
// 为什么必须有这一步：`tsc -b` 是增量构建，它靠 .tsbuildinfo 判断「要不要重新生成」。
// 如果 dist 被删掉而 tsbuildinfo 留着，tsc 会认为产物已经是最新的，
// **静默什么也不做** —— 构建"成功"退出，dist 却是空的。
//
// 我实测复现过：rm -rf packages/core/dist 之后跑 build，退出码 0，dist 不存在，
// 接着 vite 报 "failed to resolve import @archai/core"。
//
// 所以 build 必须先把产物和增量缓存一起清掉，让 tsc 无条件重新生成。
import { rmSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

const TARGETS = [
  'packages/core/dist',
  'packages/api/dist',
  'packages/web/dist',
  // 增量缓存必须一起清：只删 dist 会让 tsc 认为无需重建
  'packages/core/tsconfig.tsbuildinfo',
  'packages/api/tsconfig.tsbuildinfo',
  'packages/web/tsconfig.tsbuildinfo',
];

let removed = 0;
for (const rel of TARGETS) {
  const abs = path.join(ROOT, rel);
  if (!existsSync(abs)) continue;
  rmSync(abs, { recursive: true, force: true });
  removed += 1;
}

console.log(`清理完成：移除 ${removed} 项构建产物与增量缓存`);
