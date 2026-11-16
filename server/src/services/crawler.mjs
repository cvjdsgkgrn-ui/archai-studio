// 案例抓取：受限网络访问 → 取正文 → 提取图片候选。
import { config } from '../config.mjs';
import { safeFetch } from '../security/net.mjs';
import { extractImageUrls } from './images.mjs';
import { presetFor } from './presets.mjs';

const ENTITY = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', mdash: '—', ndash: '–', hellip: '…',
  middot: '·', times: '×',
};

// 数字实体可以是任意值，`&#x110000;` 这种越界码点会让 String.fromCodePoint 抛
// RangeError，一个畸形字符就能把整页解析打断。越界与代理区一律退回原样/替换符。
function fromCodePointSafe(n, fallback) {
  if (!Number.isInteger(n) || n <= 0 || n > 0x10ffff) return fallback;
  if (n >= 0xd800 && n <= 0xdfff) return '\ufffd';
  return String.fromCodePoint(n);
}

export function decodeEntities(text = '') {
  return String(text).replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (full, code) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      return fromCodePointSafe(Number.parseInt(code.slice(2), 16), full);
    }
    if (code.startsWith('#')) {
      return fromCodePointSafe(Number.parseInt(code.slice(1), 10), full);
    }
    return ENTITY[code.toLowerCase()] ?? full;
  });
}

export function htmlToText(html = '') {
  return decodeEntities(
    String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr|section|article|blockquote)>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .split('\n').map((line) => line.trim()).join('\n')
    .trim();
}

function metaContent(html, name) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*content=["']([^"']*)["']`, 'i');
  return decodeEntities(re.exec(html)?.[1] || '');
}

export function extractTitle(html = '') {
  const og = metaContent(html, 'og:title');
  if (og) return og.trim();
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1];
  if (h1) {
    const t = htmlToText(h1);
    if (t) return t.slice(0, 160);
  }
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  return htmlToText(title || '').slice(0, 160);
}

// 优先取 article / main 的正文，避免把导航和推荐位算进来。
export function extractContent(html = '') {
  const article = /<article[^>]*>([\s\S]*?)<\/article>/i.exec(html)?.[1]
    || /<main[^>]*>([\s\S]*?)<\/main>/i.exec(html)?.[1]
    || /<div[^>]+(?:class|id)=["'][^"']*(?:content|article|post)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(html)?.[1]
    || html;
  const cleaned = article
    .replace(/<(nav|aside|footer|header|form)[\s\S]*?<\/\1>/gi, ' ');
  return htmlToText(cleaned).slice(0, 20000);
}

// 首页/列表页的典型特征：链接很多、正文很短、标题是站点名。只做保守判定，
// 宁可让真正的文章页通过，也不把文章页误杀成「列表页」。
export function looksLikeIndexPage({ html = '', content = '', title = '' } = {}) {
  const textLength = String(content).replace(/\s+/g, '').length;
  const links = (String(html).match(/<a\b/gi) || []).length;
  const hasArticle = /<article\b|<main\b/i.test(String(html));
  const genericTitle = /首页|官网|gooood|谷德|设计网/i.test(String(title));
  return textLength < 500 && links >= 20 && (!hasArticle || genericTitle);
}

export function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ''; }
}

export function absoluteImageList(html, baseUrl) {
  const host = hostOf(baseUrl);
  const preset = presetFor(host);
  const seen = new Set();
  const out = [];
  for (const item of extractImageUrls(html, { pickTag: preset.pickTag })) {
    let url;
    try { url = new URL(item.src, baseUrl); } catch { continue; }
    if (!/^https?:$/.test(url.protocol)) continue;
    // 只保留常见位图格式，避免把 svg 图标当案例图
    if (/\.(svg|ico)(\?|$)/i.test(url.pathname)) continue;
    const key = url.href.split('?')[0];
    if (seen.has(key)) continue;
    seen.add(key);
    // 前后文在这里转纯文本：crawler 有 htmlToText，images 不该依赖它。
    const context = item.context
      ? `${htmlToText(item.context.before).slice(-180)} ${htmlToText(item.context.after).slice(0, 180)}`.replace(/\s+/g, ' ').trim()
      : '';
    out.push({ src: url.href, alt: item.alt || '', context });
    if (out.length >= 24) break;
  }
  return out;
}

export async function fetchCase(url) {
  const res = await safeFetch(url, {
    timeoutMs: config.fetchTimeoutMs,
    maxBytes: config.fetchMaxBytes,
    accept: 'text/html,application/xhtml+xml',
  });
  if (!res.ok) throw new Error(`抓取失败：HTTP ${res.status}`);
  const contentType = String(res.headers.get('content-type') || '').toLowerCase();
  if (contentType && !/html|text\/plain/.test(contentType)) {
    throw new Error(`该链接不是网页（${contentType.split(';')[0]}），请直接上传文件`);
  }
  const html = res.text;
  const title = extractTitle(html) || url;
  const content = extractContent(html);
  if (!content && !title) throw new Error('页面没有可提取的正文');
  if (looksLikeIndexPage({ html, content, title })) {
    throw new Error('这看起来是列表页/首页，不是单篇文章。请打开具体文章再复制链接（例如标题下的「阅读全文」）。');
  }
  return {
    url: res.url,
    title: title.slice(0, 200),
    source: hostOf(res.url),
    content,
    images: absoluteImageList(html, res.url),
    description: metaContent(html, 'description').slice(0, 500),
  };
}
