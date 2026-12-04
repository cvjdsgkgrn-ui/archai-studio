#!/usr/bin/env node
// 深化指令 CLI：读一份 JSON、按 DeepenInstructionSchema 校验、输出键序稳定的规范化 JSON。
//
// 为什么需要这个出口：schema 目前只在 TS 里被 import，外部（CI、手改过的 JSON、
// 建模软件的读端）想确认「这份指令是不是 archai-deepen/1」只能靠读源码猜。
// 脚本只做读文件 / 校验 / 打印，不碰几何、不写盘：几何仍由 massing 算（ADR-0010）。
//
// 用法：
//   node scripts/deepen-export.mjs <file.json>            # 校验，规范化 JSON 打到 stdout
//   node scripts/deepen-export.mjs <file.json> --check    # 只校验，stdout 留空
//
// 退出码：0 通过；1 内容不合法（JSON 语法或 schema）；2 用法或读文件错误。
//
// 注意：输出是 schema 解析后的形状 —— 未声明的字段会被 zod 丢弃，所以 stdout 才是权威副本。
import { readFileSync } from 'node:fs';

let DeepenInstructionSchema;
try {
  // 直接吃 TS 源码而不是 dist：dist 是生成物，忘记 build 时它会悄悄比 src 旧，
  // 校验结果跟着一次构建漂移是最难查的一类错。
  ({ DeepenInstructionSchema } = await import('../packages/core/src/schemas/deepen.ts'));
} catch (err) {
  console.error(`deepen-export: 加载 schema 失败：${err.message}`);
  console.error(
    `  需要 Node ≥ 22.18（当前 ${process.version}）：类型剥离默认开启，才能直接 import .ts。`,
  );
  process.exit(2);
}

const argv = process.argv.slice(2);
const check = argv.includes('--check');
const positional = argv.filter((a) => !a.startsWith('--'));
const unknownFlags = argv.filter((a) => a.startsWith('--') && a !== '--check');

if (unknownFlags.length > 0 || positional.length !== 1) {
  console.error('用法: node scripts/deepen-export.mjs <file.json> [--check]');
  process.exit(2);
}

const file = positional[0];
let text;
try {
  // 去掉 BOM：Windows 记事本另存的 UTF-8 会带 BOM，JSON.parse 会把它当非法字符，
  // 报出来却是「position 0」这种查不出原因的错。
  text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
} catch (err) {
  console.error(`deepen-export: 读不到 ${file}：${err.message}`);
  process.exit(2);
}

let input;
try {
  input = JSON.parse(text);
} catch (err) {
  console.error(`deepen-export: ${file} 不是合法 JSON：${err.message}`);
  process.exit(1);
}

const result = DeepenInstructionSchema.safeParse(input);
if (!result.success) {
  const issues = result.error.issues;
  console.error(`deepen-export: ${file} 不符合 archai-deepen/1（${issues.length} 处）：`);
  for (const issue of issues) {
    const where = issue.path.length > 0 ? issue.path.join('.') : '(root)';
    console.error(`  ${where}: ${issue.message}`);
  }
  process.exit(1);
}

const data = result.data;
const floorCount = data.blocks.reduce((n, block) => n + block.floors.length, 0);

if (check) {
  // --check 是静默闸门：stdout 不输出，状态只走 stderr，方便管道里 `... --check > /dev/null`。
  console.error(`✓ ${file} 通过（${data.blocks.length} 个体块 / ${floorCount} 层）`);
} else {
  process.stdout.write(JSON.stringify(sortKeys(data), null, 2) + '\n');
}

/**
 * 键序规范化：对象键按 UTF-16 码元排序，数组保持原序。
 * 数组不能排 —— floors 是建造顺序（deepen.ts 里写死的契约），排了就改语义。
 */
function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = sortKeys(value[key]);
    return out;
  }
  return value;
}
