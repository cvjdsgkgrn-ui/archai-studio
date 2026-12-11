#!/usr/bin/env node
// docs 链接检查：扫描 docs/ 下所有 .md 的行内链接 `[x](path)`，
// 对相对路径检查目标文件是否存在，列出失效链接。
//
// 用法：node scripts/check-doc-links.mjs
// 退出码：0 = 无失效链接；1 = 有失效链接；2 = docs 目录不可用。
//
// 范围：
// - 只查行内链接 `[x](path)`；图片 `![x](path)` 与引用式链接 `[x][ref]` 不查。
// - 跳过外链（http/https/mailto 等协议）、页内锚点（#...）、根路径（/...）。
// - 相对路径按链接所在 .md 的目录解析；忽略 `#anchor` 与 `?query`；
//   支持 `<...>` 包裹的空格路径和 %20 等转义。
// - 代码块（``` / ~~~）与行内代码中的内容不参与检查。
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DOCS = path.join(ROOT, 'docs');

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

// 保留行号：围栏代码块整段清空，行内代码替换为等长空格。
function stripCode(text) {
  let inFence = false;
  return text.split('\n').map((line) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      return '';
    }
    if (inFence) return '';
    return line.replace(/`[^`\n]*`/g, (match) => ' '.repeat(match.length));
  });
}

// 从 `(` 之后读目标，返回 { dest, end }，end 指向收尾的 `)`。
function readDestination(line, start) {
  let i = start;
  while (line[i] === ' ' || line[i] === '\t') i += 1;

  if (line[i] === '<') {
    let dest = '';
    i += 1;
    while (i < line.length && line[i] !== '>') {
      if (line[i] === '\\' && i + 1 < line.length) {
        dest += line[i + 1];
        i += 2;
        continue;
      }
      dest += line[i];
      i += 1;
    }
    if (line[i] !== '>') return null;
    i += 1;
    let parens = 0;
    while (i < line.length) {
      if (line[i] === '(') parens += 1;
      else if (line[i] === ')') {
        if (parens === 0) return { dest, end: i };
        parens -= 1;
      }
      i += 1;
    }
    return null;
  }

  let dest = '';
  let parens = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '\\' && i + 1 < line.length) {
      dest += line[i + 1];
      i += 2;
      continue;
    }
    if (ch === '(') {
      parens += 1;
      dest += ch;
      i += 1;
      continue;
    }
    if (ch === ')') {
      if (parens === 0) return { dest: dest.trim(), end: i };
      parens -= 1;
      dest += ch;
      i += 1;
      continue;
    }
    // 无尖括号时目标不能含空白，后面是可选 title。
    if (/\s/.test(ch) && parens === 0) {
      let titleParens = 0;
      while (i < line.length) {
        if (line[i] === '(') titleParens += 1;
        else if (line[i] === ')') {
          if (titleParens === 0) return { dest: dest.trim(), end: i };
          titleParens -= 1;
        }
        i += 1;
      }
      return null;
    }
    dest += ch;
    i += 1;
  }
  return null;
}

function extractLinks(line) {
  const links = [];
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] !== '[' || line[i - 1] === '!') continue;

    let depth = 0;
    let j = i + 1;
    for (; j < line.length; j += 1) {
      if (line[j] === '\\') {
        j += 1;
        continue;
      }
      if (line[j] === '[') depth += 1;
      else if (line[j] === ']') {
        if (depth === 0) break;
        depth -= 1;
      }
    }
    if (j >= line.length || line[j + 1] !== '(') continue;

    const parsed = readDestination(line, j + 2);
    if (!parsed) continue;
    links.push({ text: line.slice(i + 1, j), dest: parsed.dest });
    i = parsed.end;
  }
  return links;
}

function isSkipped(dest) {
  if (dest === '') return true;
  if (dest.startsWith('#')) return true; // 页内锚点
  if (dest.startsWith('//')) return true; // 协议相对外链
  if (dest.startsWith('/')) return true; // 根路径 / 绝对路径
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(dest)) return true; // http:、mailto:、file: 等
  return false;
}

function main() {
  if (!existsSync(DOCS)) {
    console.error(`docs 目录不存在：${DOCS}`);
    process.exit(2);
  }

  const files = walk(DOCS);
  const broken = [];
  let checked = 0;

  for (const file of files) {
    const lines = stripCode(readFileSync(file, 'utf8'));
    lines.forEach((line, index) => {
      for (const link of extractLinks(line)) {
        if (isSkipped(link.dest)) continue;

        let target = link.dest.split('#')[0].split('?')[0];
        if (target === '') continue;
        try {
          target = decodeURIComponent(target);
        } catch {
          // 保留原始写法，交给 existsSync 判断
        }

        checked += 1;
        const abs = path.resolve(path.dirname(file), target);
        if (!existsSync(abs)) {
          broken.push({
            file: path.relative(ROOT, file).split(path.sep).join('/'),
            line: index + 1,
            text: link.text,
            dest: link.dest,
          });
        }
      }
    });
  }

  for (const item of broken) {
    const label = item.text.length > 60 ? `${item.text.slice(0, 57)}...` : item.text;
    console.log(`${item.file}:${item.line}  [${label}](${item.dest})`);
  }

  if (broken.length > 0) {
    console.log(
      `\n扫描 ${files.length} 个 Markdown 文件、${checked} 条相对链接，发现 ${broken.length} 条失效链接。`,
    );
    process.exit(1);
  }

  console.log(
    `扫描 ${files.length} 个 Markdown 文件、${checked} 条相对链接，未发现失效链接。`,
  );
  process.exit(0);
}

main();
