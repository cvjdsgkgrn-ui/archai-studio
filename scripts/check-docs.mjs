#!/usr/bin/env node
// docs 体检：标题 / 占位符 / 路径引用。
//
// 用法：node scripts/check-docs.mjs
// 退出码：0 = 全部合规；1 = 有不合规；2 = docs 目录不可用。
//
// 规则：
// 1. 每个 .md 的第一个非空行必须是 ATX 标题（`#` ~ `######` + 空格）。
// 2. 正文不出现 `TODO` / `待补` 占位。两种“明确说明”的情况放行：
//    - 该行带 `<!-- check-docs:allow-placeholder -->` 注释；
//    - 占位词后紧跟非空括号说明，如 `TODO（等 X 合并后再补）`。
// 3. `packages/...` / `site/...` 形式的具体路径必须能在仓库根下找到。
//    带通配符（* ? { } [ ] < > $ | …）的是模式而非具体文件，跳过。
//    路径按仓库根解析，不是相对当前 .md 文件。
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const DOCS = path.join(ROOT, 'docs');
const PATH_RE = /(?<![A-Za-z0-9_./-])((?:packages|site)\/[A-Za-z0-9_./-]*)/g;
const GLOB_CHARS = ['*', '?', '{', '}', '[', ']', '<', '>', '$', '|', '…'];
const WAIVER = '<!-- check-docs:allow-placeholder';

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(abs));
    else if (entry.isFile() && entry.name.endsWith('.md')) out.push(abs);
  }
  return out;
}

function isTodoPlaceholder(line, index, word) {
  if (word !== 'TODO') return true;
  const before = line[index - 1] ?? '';
  const after = line[index + word.length] ?? '';
  return !/[A-Za-z0-9_]/.test(before) && !/[A-Za-z0-9_]/.test(after);
}

function hasInlineReason(line, end) {
  const rest = line.slice(end);
  const m = /^[（(]([^）)]*)[）)]/.exec(rest);
  return Boolean(m && m[1].trim());
}

export function checkFile(abs) {
  const rel = path.relative(ROOT, abs).split(path.sep).join('/');
  const lines = readFileSync(abs, 'utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/);
  const issues = [];

  const firstContent = lines.findIndex((line) => line.trim() !== '');
  if (firstContent === -1) {
    issues.push({ line: 1, rule: '标题', detail: '空文件，缺少 # 标题' });
  } else if (!/^#{1,6}[ \t]+/.test(lines[firstContent])) {
    const head = lines[firstContent].trim().slice(0, 60);
    issues.push({
      line: firstContent + 1,
      rule: '标题',
      detail: `首行不是 # 标题：${head}`,
    });
  }

  const paths = new Map();
  lines.forEach((line, i) => {
    if (!line.includes(WAIVER)) {
      for (const m of line.matchAll(/TODO|待补/g)) {
        if (!isTodoPlaceholder(line, m.index, m[0])) continue;
        if (hasInlineReason(line, m.index + m[0].length)) continue;
        issues.push({
          line: i + 1,
          rule: '占位符',
          detail: `出现「${m[0]}」`,
        });
        break; // 一行只报一次，避免同一行里多个占位刷屏
      }
    }

    for (const m of line.matchAll(PATH_RE)) {
      let ref = m[1].replace(/:\d+(?::\d+)?$/, '').replace(/[.,;:!?]+$/, '');
      if (!ref || ref === 'packages/' || ref === 'site/') continue;
      if (ref.includes('...') || GLOB_CHARS.some((c) => ref.includes(c))) continue;
      if (ref.split('/').some((seg) => seg === '..')) continue;

      if (!paths.has(ref)) paths.set(ref, { line: i + 1, count: 0 });
      paths.get(ref).count += 1;
    }
  });

  for (const [ref, meta] of paths) {
    if (existsSync(path.join(ROOT, ref))) continue;
    const extra = meta.count > 1 ? `（共 ${meta.count} 处引用）` : '';
    issues.push({
      line: meta.line,
      rule: '路径',
      detail: `路径不存在：${ref}${extra}`,
    });
  }

  return { rel, issues };
}

function main() {
  if (!existsSync(DOCS)) {
    console.error(`找不到 docs 目录：${DOCS}`);
    process.exit(2);
  }

  const files = walk(DOCS);
  const results = files.map((abs) => checkFile(abs));
  const total = results.reduce((n, r) => n + r.issues.length, 0);

  console.log(`docs 检查（${files.length} 个文件）`);
  if (total === 0) {
    console.log('✓ 全部合规：标题、占位符、路径引用均通过。');
    process.exit(0);
  }

  const ruleCount = { 标题: 0, 占位符: 0, 路径: 0 };
  for (const { rel, issues } of results) {
    if (issues.length === 0) continue;
    for (const issue of issues) {
      ruleCount[issue.rule] += 1;
      console.log(`✗ ${rel}:${issue.line} [${issue.rule}] ${issue.detail}`);
    }
  }

  console.log(
    `\n合计 ${total} 处不合规（标题 ${ruleCount.标题} / 占位符 ${ruleCount.占位符} / 路径 ${ruleCount.路径}），涉及 ${
      results.filter((r) => r.issues.length).length
    } 个文件。`,
  );
  process.exit(1);
}

// 仅当本文件被 `node scripts/check-docs.mjs` 直接执行时才跑 CLI；
// 测试 import checkFile 时不能触发扫描，更不能 process.exit。
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main();
}
