#!/usr/bin/env node
// 把 DeepenInstructionSchema 导出成 JSON Schema，给外部读端（建模软件 / CI / 手改 JSON 的人）
// 一份不用读 TS 源码就能核对契约的派生视图。schema 本身仍只有 deepen.ts 一份（ADR-0010）。
//
// 为什么不是 zod-to-json-schema：仓库里没装它，且它只支持 zod v3；本仓库是 zod 4，
// `z.toJSONSchema` 是官方内置的等价实现 —— 零新增依赖。也不手写转换器：自己维护一套
// 跟 zod 语义脱节的映射，迟早会跟 deepen.ts 漂移，而漂移的 schema 比没有 schema 更危险。
//
// 用法：
//   node scripts/deepen-schema-export.mjs           # 生成 / 覆盖 docs/schemas/archai-deepen-1.json
//   node scripts/deepen-schema-export.mjs --check   # 只比对，文件过期则退出 1（给 CI 当闸门）
//
// 退出码：0 成功 / 无漂移；1 --check 发现漂移；2 加载 schema、用法或写盘错误。
//
// 注意：zod 的 .refine() 在 JSON Schema 里表达不出来 —— datum.elevation 的 ±100000 区间
// 就是这一类。导出的文件只能描述结构，区间仍靠 zod 运行时兜底，文件里有 $comment 标注。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

let DeepenInstructionSchema;
let toJSONSchema;
try {
  // 和 deepen-export.mjs 一样直接吃 TS 源码：dist 是生成物，忘记 build 时它会悄悄比 src 旧。
  ({ DeepenInstructionSchema } = await import('../packages/core/src/schemas/deepen.ts'));
  ({ toJSONSchema } = await import('zod'));
} catch (err) {
  console.error(`deepen-schema-export: 加载 schema 失败：${err.message}`);
  console.error(
    `  需要 Node ≥ 22.18（当前 ${process.version}）：类型剥离默认开启，才能直接 import .ts。`,
  );
  process.exit(2);
}

const argv = process.argv.slice(2);
const check = argv.includes('--check');
const unknownFlags = argv.filter((a) => a.startsWith('--') && a !== '--check');
const positional = argv.filter((a) => !a.startsWith('--'));

if (unknownFlags.length > 0 || positional.length > 0) {
  console.error('用法: node scripts/deepen-schema-export.mjs [--check]');
  process.exit(2);
}

const targetPath = fileURLToPath(new URL('../docs/schemas/archai-deepen-1.json', import.meta.url));

// draft-7：外部读端多是 Python jsonschema / ajv 这类老工具，认 draft-7 的最多；
// 这份契约没有 draft 2020-12 才有的特性，没必要为它抬高消费端的门槛。
const generated = toJSONSchema(DeepenInstructionSchema, { target: 'draft-7' });

// $schema 提到最前，再补两条人能读、校验器会忽略的元信息，其余键序交给 zod 保持稳定。
const { $schema, ...body } = generated;
const doc = {
  $schema,
  title: 'archai-deepen/1 深化指令',
  $comment:
    'datum.elevation 的 [-100000, 100000] 区间由 zod .refine() 校验，JSON Schema 无法表达：' +
    '结构通过不代表数值通过，读端不要当它已经校验过。',
  ...body,
};

const text = `${JSON.stringify(doc, null, 2)}\n`;

if (check) {
  let existing;
  try {
    existing = readFileSync(targetPath, 'utf8');
  } catch (err) {
    console.error(`deepen-schema-export: 读不到 ${targetPath}：${err.message}`);
    process.exit(1);
  }
  if (existing !== text) {
    console.error(
      `✗ ${relative(process.cwd(), targetPath)} 与 deepen.ts 不一致：重跑 node scripts/deepen-schema-export.mjs`,
    );
    process.exit(1);
  }
  console.error('✓ JSON Schema 与 deepen.ts 一致');
  process.exit(0);
}

try {
  mkdirSync(dirname(targetPath), { recursive: true });
  writeFileSync(targetPath, text);
} catch (err) {
  console.error(`deepen-schema-export: 写不进 ${targetPath}：${err.message}`);
  process.exit(2);
}

console.error(`✓ 已写入 ${relative(process.cwd(), targetPath)}（${Object.keys(body.properties).length} 个顶层字段）`);
