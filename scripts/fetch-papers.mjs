#!/usr/bin/env node
// 抓 arXiv 论文：给定主题，拉元数据 + 下载 PDF 到 outbox/papers/<slug>/
//   node scripts/fetch-papers.mjs "floor plan generation" --n=12
//   node scripts/fetch-papers.mjs 2105.12245            # 直接按 arXiv ID
//   node scripts/fetch-papers.mjs "..." --n=5 --json     # 只出 JSON，不写盘
// 只用 Node 内置能力，无第三方依赖。

import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const jsonOnly = args.includes('--json');
const nArg = args.find((a) => a.startsWith('--n='));
const max = nArg ? Math.max(1, Number(nArg.slice(4)) || 10) : 10;
const query = args.filter((a) => !a.startsWith('--')).join(' ').trim();
if (!query) {
  console.error('用法: node scripts/fetch-papers.mjs "<主题>" [--n=10] [--json]');
  process.exit(2);
}

const isId = /^(\d{4}\.\d{4,5})(v\d+)?$/.test(query) || /arxiv\.org\/(abs|pdf)\//.test(query);
const idFromUrl = (q) => (q.match(/(\d{4}\.\d{4,5})(v\d+)?/) || [])[1];
const url = isId
  ? 'https://export.arxiv.org/api/query?id_list=' + (idFromUrl(query) || query)
  : 'https://export.arxiv.org/api/query?search_query=' +
    // arXiv 把整句加引号当短语匹配，5 个词的短语实测 0 命中；没写引号就按 AND 拼
    encodeURIComponent(query.includes('"') ? query : query.split(/\s+/).map((w) => (w.includes(':') ? w : 'all:' + w)).join(' AND ')) +
    '&start=0&max_results=' + max + '&sortBy=relevance&sortOrder=descending';

const res = await fetch(url, { headers: { 'user-agent': 'archai-studio/paper-fetch' } });
if (!res.ok) { console.error('arXiv API ' + res.status); process.exit(1); }
const xml = await res.text();

const pick = (s, tag) => {
  const m = s.match(new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)</' + tag + '>'));
  return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim() : '';
};
const clean = (s) => s.replace(/\s+/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').trim();

const entries = xml.split('<entry>').slice(1).map((chunk) => {
  const body = chunk.split('</entry>')[0];
  const rawId = pick(body, 'id');
  const id = (rawId.match(/(\d{4}\.\d{4,5})(v\d+)?/) || [])[0] || rawId;
  const pdfHref = (body.match(/<link[^>]*title="pdf"[^>]*href="([^"]+)"/) || [])[1] || '';
  return {
    id,
    abs: 'https://arxiv.org/abs/' + id,
    // arxiv.org 的 PDF 直连实测只有 ~9 KB/s，export 镜像 ~680 KB/s，统一走 export；
    // 旧式 ID（hep-ph/9605300）拼不进 export 路径，退回 API 给的 href
    pdf: /^\d{4}\.\d{4,5}/.test(id) ? 'https://export.arxiv.org/pdf/' + id : pdfHref || 'https://arxiv.org/pdf/' + id,
    title: clean(pick(body, 'title')),
    authors: [...body.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) => clean(m[1])),
    published: pick(body, 'published').slice(0, 10),
    category: (body.match(/<arxiv:primary_category[^>]*term="([^"]+)"/) || [])[1] || '',
    abstract: clean(pick(body, 'summary')).replace(/^Abstract:\s*/i, ''),
  };
});

if (!entries.length) { console.error('没抓到条目，检查主题词'); process.exit(1); }

if (jsonOnly) { console.log(JSON.stringify(entries, null, 2)); process.exit(0); }

const slug = query.replace(/[^\w\u4e00-\u9fa5]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'papers';
const dir = path.join('outbox', 'papers', slug);
await mkdir(dir, { recursive: true });

const download = async (p) => {
  const file = path.join(dir, p.id + '.pdf');
  if (existsSync(file)) { const st = (await readFile(file)).length; return { file, bytes: st, cached: true }; }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 90000);
  const r = await fetch(p.pdf, { signal: ctl.signal, headers: { 'user-agent': 'archai-studio/paper-fetch' } });
  clearTimeout(timer);
  if (!r.ok) return { file: '', bytes: 0, error: 'HTTP ' + r.status };
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.subarray(0, 4).toString() !== '%PDF') return { file: '', bytes: buf.length, error: 'not pdf' };
  await writeFile(file, buf);
  return { file, bytes: buf.length };
};

for (const p of entries) {
  p.local = await download(p);
  await new Promise((r) => setTimeout(r, 1200)); // arXiv 礼貌间隔
}

const rows = entries.map((p) => ({
  标题: p.title,
  日期: p.published,
  分类: p.category,
  作者: p.authors.slice(0, 3).join(', ') + (p.authors.length > 3 ? ' 等' : ''),
  arXiv: p.id,
  PDF: p.local.file ? path.basename(p.local.file) + ' (' + Math.round(p.local.bytes / 1024) + ' KB' + (p.local.cached ? ', 已有' : '') + ')' : 'FAILED: ' + p.local.error,
}));
console.table(rows);

await writeFile(path.join(dir, 'index.json'), JSON.stringify({ query, fetchedAt: new Date().toISOString(), entries }, null, 2));
console.log('\n' + entries.length + ' 篇 → ' + dir + '/');
