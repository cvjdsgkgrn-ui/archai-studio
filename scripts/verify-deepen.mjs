#!/usr/bin/env node
// 深化指令校验闸门：node scripts/verify-deepen.mjs <file.json>
//
// 直接调用 scripts/deepen-export.mjs --check，不复制 schema 与解析逻辑：
// 同一份 zod schema、同一套 BOM / JSON / 文件读取错误处理，deepen-export 改了这里自动跟上。
// 只把结果压成一行 PASS / FAIL + 原因，便于 CI、提交前自检或别的脚本消费。
//
// 退出码：0 PASS；1 FAIL（JSON 不合法、schema 不符、读不到文件、schema 加载失败）；
//         2 用法错误（缺参数、多参数或 flag）。

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
if (argv.length !== 1 || argv[0].startsWith('--')) {
  console.error('用法: node scripts/verify-deepen.mjs <file.json>');
  process.exit(2);
}

const file = argv[0];
const exportScript = fileURLToPath(new URL('./deepen-export.mjs', import.meta.url));
const run = spawnSync(process.execPath, [exportScript, file, '--check'], { encoding: 'utf8' });

if (run.error) {
  console.log(`FAIL ${file} 无法启动校验器：${run.error.message}`);
  process.exit(1);
}

const reason = compact(run.stderr || '');

if (run.status === 0) {
  console.log(`PASS ${file} ${passSummary(reason)}`);
  process.exit(0);
}

const fallback = run.signal ? `校验器被信号 ${run.signal} 终止` : `校验失败（退出码 ${run.status}）`;
console.log(`FAIL ${file} ${reason || fallback}`);
process.exit(1);

/**
 * --check 通过时 stderr 只有一行：✓ <file> 通过（N 个体块 / M 层）。
 * 失败时可能首行是摘要、其后每行一处 issue；压成一行，行间用「；」。
 */
function compact(stderr) {
  const lines = stderr
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';

  const escapedFile = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const first = lines[0]
    .replace(/^deepen-export:\s*/, '')
    .replace(new RegExp(`^${escapedFile}\\s*`), '');
  // schema 摘要行以「：」结尾，后面每行一处 issue；JSON.parse 的报错则可能把
  // 被截断的原文换行，换行处补空格比补「：」通顺。
  const isHeadline = /：$/.test(first);
  const head = first.replace(/：$/, '');
  const rest = lines.slice(1).map((line) => line.replace(/^deepen-export:\s*/, ''));

  if (rest.length === 0) return head;
  return isHeadline ? `${head}：${rest.join('；')}` : `${head} ${rest.join(' ')}`;
}

function passSummary(reason) {
  return /通过（[^）]*）/.exec(reason)?.[0] ?? '校验通过';
}
