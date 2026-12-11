#!/usr/bin/env node
// docs 文本规范体检：标题 / 段落空行 / 代码块语言标注。
//
// 用法：node scripts/lint-docs.mjs
// 退出码：0 = 全部合规；1 = 有不合规；2 = docs 目录不可用。
//
// 规则：
// 1. 首行（跳过 BOM 与开头空行）必须是 ATX 标题，`#` ~ `######` + 空格 + 标题文字。
// 2. 块与块之间必须有空行。按 Markdown 语义，相邻正文行属于同一段（硬换行不断段），
//    所以只判定块边界：段落 ↔ 标题 / 列表 / 表格 / 围栏 / 引用 之间漏空行即报告。
//    同一块内部（段落续行、列表项之间、表格行之间）不要求空行。
//    列表的惰性续行与缩进续行视为列表内部，不报。
// 3. ``` / ~~~ 围栏代码块必须带非空语言标注，例如 ```ts。
//    纯文本块需显式写 ```text，不允许裸 ```。
//
// 已知边界：未闭合的围栏会让其后内容整体按代码处理（不再参与规则 2），
// 本脚本不报告未闭合，交由渲染器与人工发现；4 空格缩进的围栏按缩进代码块处理。
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const DOCS = path.join(ROOT, 'docs');

const HEADING_RE = /^#{1,6}[ \t]+\S/;
const LIST_RE = /^(?:[-*+]|\d{1,9}[.)])[ \t]+\S/;
const SETEXT_RE = /^(?:=+|-+)[ \t]*$/;
const THEMATIC_RE = /^(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const FENCE_RE = /^(\s{0,3})(`{3,}|~{3,})(.*)$/;
const CLOSE_FENCE_RE = /^\s{0,3}(`{3,}|~{3,})[ \t]*$/;

const LABEL = {
  heading: '标题',
  paragraph: '段落',
  list: '列表',
  table: '表格',
  fence: '代码块',
  quote: '引用',
  code: '缩进代码',
  rule: '分隔线',
};

/** 递归收集 docs 下的 .md，按相对路径排序，保证输出稳定。 */
function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(abs));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) out.push(abs);
  }
  return out;
}

/** 判定一行的块类型；prevType 用于识别 setext 标题下划线。 */
function classify(line, prevType) {
  const expanded = line.replace(/\t/g, '    ');
  if (expanded.trim() === '') return 'blank';
  if (/^\s{4,}/.test(expanded)) return 'code';
  const t = expanded.trim();
  if (HEADING_RE.test(t)) return 'heading';
  if (SETEXT_RE.test(t)) return prevType === 'paragraph' ? 'heading' : 'rule';
  if (THEMATIC_RE.test(t)) return 'rule';
  if (LIST_RE.test(t)) return 'list';
  if (t.startsWith('>')) return 'quote';
  if (t.startsWith('|')) return 'table';
  return 'paragraph';
}

/** 截取一行用于报错展示，避免超长行刷屏。 */
function excerpt(line, max = 40) {
  const t = line.trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

export function lintFile(abs) {
  const rel = path.relative(ROOT, abs).split(path.sep).join('/');
  const lines = readFileSync(abs, 'utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/);
  const issues = [];

  // 规则 1：首个非空行是标题。
  const firstContent = lines.findIndex((line) => line.trim() !== '');
  if (firstContent === -1) {
    issues.push({ line: 1, rule: '标题', detail: '空文件，缺少 # 标题' });
  } else if (!HEADING_RE.test(lines[firstContent].trim())) {
    issues.push({
      line: firstContent + 1,
      rule: '标题',
      detail: `首行不是 # 标题：${excerpt(lines[firstContent])}`,
    });
  }

  // 规则 2 / 规则 3：单趟扫描，围栏内跳过块边界判断。
  let fence = null;
  let inList = false;
  let prevType = 'blank';
  let prevLine = '';
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    if (fence) {
      const close = CLOSE_FENCE_RE.exec(line);
      if (close && close[1][0] === fence.char && close[1].length >= fence.length) {
        fence = null;
        inList = false;
        prevType = 'fence';
        prevLine = line;
      }
      continue;
    }

    const open = FENCE_RE.exec(line);
    if (open) {
      const info = open[3].trim();
      if (info === '') {
        issues.push({
          line: i + 1,
          rule: '代码块语言',
          detail: `围栏代码块缺少语言标注（${open[2]}）`,
        });
      }
      fence = { char: open[2][0], length: open[2].length };
      inList = false;
      prevType = 'fence';
      prevLine = line;
      continue;
    }

    const type = classify(line, prevType);
    if (type === 'blank') {
      inList = false;
      prevType = 'blank';
      prevLine = line;
      continue;
    }

    // 列表块只在空行处结束；列表项、惰性续行、缩进续行都算列表内部。
    if (inList && (type === 'list' || type === 'paragraph' || type === 'code')) {
      prevType = 'list';
      prevLine = line;
      continue;
    }

    const setextUnderline = type === 'heading' && prevType === 'paragraph' && SETEXT_RE.test(line.trim());

    if (prevType !== 'blank' && type !== prevType && !setextUnderline) {
      issues.push({
        line: i + 1,
        rule: '段落空行',
        detail: `${LABEL[prevType]}与${LABEL[type]}之间没有空行：「${excerpt(prevLine, 28)}」→「${excerpt(line, 28)}」`,
      });
    }

    inList = type === 'list';
    prevType = type;
    prevLine = line;
  }

  return { rel, issues };
}

function main() {
  if (!existsSync(DOCS)) {
    console.error(`找不到 docs 目录：${DOCS}`);
    process.exit(2);
  }

  const files = walk(DOCS);
  const results = files.map((abs) => lintFile(abs));
  const total = results.reduce((n, r) => n + r.issues.length, 0);

  console.log(`docs 文本规范检查（${files.length} 个 .md 文件）`);
  if (total === 0) {
    console.log('✓ 全部合规：标题、段落空行、代码块语言均通过。');
    process.exit(0);
  }

  const ruleCount = { 标题: 0, 段落空行: 0, 代码块语言: 0 };
  for (const { rel, issues } of results) {
    if (issues.length === 0) continue;
    for (const issue of issues) {
      ruleCount[issue.rule] += 1;
      console.log(`✗ ${rel}:${issue.line} [${issue.rule}] ${issue.detail}`);
    }
  }

  console.log(
    `\n合计 ${total} 处不合规（标题 ${ruleCount.标题} / 段落空行 ${ruleCount.段落空行} / 代码块语言 ${ruleCount.代码块语言}），涉及 ${
      results.filter((r) => r.issues.length > 0).length
    } 个文件。`,
  );
  process.exit(1);
}

// 仅当本文件被 `node scripts/lint-docs.mjs` 直接执行时才跑 CLI；
// 被测试 import lintFile 时不触发扫描，更不能 process.exit。
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main();
}
