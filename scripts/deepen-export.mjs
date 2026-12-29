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
//   node scripts/deepen-export.mjs --help                 # 打印用法/参数/示例，退出 0
//
// 退出码：0 通过（含 --help）；1 内容不合法（JSON 语法或 schema）；2 用法或读文件错误。
//
// 注意：输出是 schema 解析后的形状 —— 未声明的字段会被 zod 丢弃，所以 stdout 才是权威副本。
import { readFileSync } from 'node:fs';

const argv = process.argv.slice(2);

// --help 放在加载 schema 之前：帮助是纯文本，不该因为 Node 版本不够或 .ts 加载失败
// 而变成「看不到用法」——那正是最需要看用法的时候。
if (argv.includes('--help')) {
  printHelp();
  process.exit(0);
}

const check = argv.includes('--check');
const fromBridge = argv.includes('--from-bridge');
const positional = argv.filter((a) => !a.startsWith('--'));
const unknownFlags = argv.filter((a) => a.startsWith('--') && a !== '--check' && a !== '--from-bridge');

if (unknownFlags.length > 0 || positional.length !== 1) {
  console.error('用法: node scripts/deepen-export.mjs <file.json> [--from-bridge] [--check]');
  console.error('      node scripts/deepen-export.mjs --help   # 看完整用法、参数与示例');
  process.exit(2);
}

let DeepenInstructionSchema;
let fromPythonShape;
try {
  // 默认模式直接吃 TS 源码而不是 dist（deepen.ts 无相对 .js 依赖）；
  // --from-bridge 需要经由 deepen-adapter.ts（内部 import ./deepen.js），因此按需走编译产物 dist。
  ({ DeepenInstructionSchema } = await import('../packages/core/src/schemas/deepen.ts'));
  if (fromBridge) {
    ({ fromPythonShape } = await import('../packages/core/dist/schemas/deepen-adapter.js'));
  }
} catch (err) {
  console.error(`deepen-export: 加载 schema 失败：${err.message}`);
  console.error(
    fromBridge
      ? '  --from-bridge 需要先执行 npm run build -w @archai/core。'
      : `  需要 Node ≥ 22.18（当前 ${process.version}）：类型剥离默认开启，才能直接 import .ts。`,
  );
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

let candidate = input;
if (fromBridge) {
  try {
    candidate = fromPythonShape(input);
  } catch (err) {
    console.error(`deepen-export: ${file} 转换 bridge 几何形态失败：${err.message}`);
    process.exit(1);
  }
}

const result = DeepenInstructionSchema.safeParse(candidate);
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

function printHelp() {
  const lines = [
    'deepen-export —— 校验 archai-deepen/1 深化指令，输出键序稳定的规范化 JSON',
    '',
    '用法：',
    '  node scripts/deepen-export.mjs <file.json>            校验并输出规范化 JSON 到 stdout',
    '  node scripts/deepen-export.mjs <file.json> --check    只校验，stdout 留空，结果写 stderr',
    '  node scripts/deepen-export.mjs --help                 打印本帮助并退出 0',
    '',
    '参数：',
    '  <file.json>   必填。要校验的深化指令 JSON 文件（schema 版本 archai-deepen/1）。',
    '  --check       可选。静默闸门：stdout 不输出，通过与否只走 stderr，便于 `... --check > /dev/null`。',
    '  --help        可选。打印用法、参数、退出码与示例后退出 0，不需要任何输入文件。',
    '',
    '退出码：',
    '  0  校验通过（或 --help）',
    '  1  内容不合法：JSON 语法错误，或不符合 archai-deepen/1',
    '  2  用法错误、读不到文件、schema 加载失败（需 Node ≥ 22.18）',
    '',
    '示例：',
    '  node scripts/deepen-export.mjs path/to/instruction.json > normalized.json',
    '  # 校验通过后 stdout 即权威副本：未声明字段会被 zod 丢弃，按 UTF-16 码元排序稳定输出。',
  ];
  console.log(lines.join('\n'));
}
