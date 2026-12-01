// 网页抓取的纯函数部分：实体解码、去标签、标题/正文提取、图片绝对化。
//
// 这些都是「给定 HTML 字符串，输出确定结果」，没有网络。放 core 才能被对照测试盯住。
// 真正发请求的 fetchCase 在 api 层，因为它必须走 SSRF 守卫。
import { extractImageUrls } from './images.js';
import { presetFor, allowedImageHosts } from './presets.js';

const ENTITY: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', mdash: '—', ndash: '–', hellip: '…',
  middot: '·', times: '×',
};

/**
 * 数字实体可以是任意值，`&#x110000;` 这种越界码点会让 String.fromCodePoint 抛
 * RangeError —— 一个畸形字符就能把整页解析打断。
 *
 * 越界与 0 退回原样，代理区退回替换符：代理区单独出现是非法字符，
 * 保留原样会让下游的 JSON 序列化出问题。
 */
function fromCodePointSafe(n: number, fallback: string): string {
  if (!Number.isInteger(n) || n <= 0 || n > 0x10ffff) return fallback;
  if (n >= 0xd800 && n <= 0xdfff) return '\ufffd';
  return String.fromCodePoint(n);
}

export function decodeEntities(text = ''): string {
  return String(text).replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (full, code: string) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      return fromCodePointSafe(Number.parseInt(code.slice(2), 16), full);
    }
    if (code.startsWith('#')) {
      return fromCodePointSafe(Number.parseInt(code.slice(1), 10), full);
    }
    return ENTITY[code.toLowerCase()] ?? full;
  });
}

/**
 * 去标签并保留段落。
 *
 * script / style / noscript / svg 整段丢掉：它们的文本会被误当成正文，
 * 而且 SVG 里的 path 数据一旦进了正文，关键词匹配会全乱。
 */
export function htmlToText(html = ''): string {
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
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .trim();
}

function metaContent(html: string, name: string): string {
  // 转义 name 里的冒号（og:title）：RegExp 里它是普通字符，但拼字符串时更安全。
  const safe = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${safe}["'][^>]*content=["']([^"']*)["']`, 'i');
  return decodeEntities(re.exec(html)?.[1] ?? '');
}

/** 标题优先级：og:title → h1 → <title>。 */
export function extractTitle(html = ''): string {
  const og = metaContent(html, 'og:title');
  if (og) return og.trim();
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1];
  if (h1) {
    const t = htmlToText(h1);
    if (t) return t.slice(0, 160);
  }
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  return htmlToText(title ?? '').slice(0, 160);
}

/** 优先取 article / main 的正文，避免把导航和推荐位算进来。 */
export function extractContent(html = ''): string {
  const article =
    /<article[^>]*>([\s\S]*?)<\/article>/i.exec(html)?.[1] ??
    /<main[^>]*>([\s\S]*?)<\/main>/i.exec(html)?.[1] ??
    /<div[^>]+(?:class|id)=["'][^"']*(?:content|article|post)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(html)?.[1] ??
    html;
  // 容器里还可能嵌着导航、侧栏、页脚、表单：它们的文字不该算正文。
  const cleaned = article.replace(/<(nav|aside|footer|header|form)[\s\S]*?<\/\1>/gi, ' ');
  return htmlToText(cleaned).slice(0, 20000);
}

/**
 * 首页/列表页的典型特征：链接很多、正文很短、标题是站点名。
 *
 * 只做保守判定：宁可让真正的文章页通过，也不把文章页误杀成「列表页」——
 * 误杀会让用户以为抓取功能坏了，而这比放一个列表页进来严重得多。
 */
export function looksLikeIndexPage(input: { html?: string; content?: string; title?: string } = {}): boolean {
  const { html = '', content = '', title = '' } = input;
  const textLength = String(content).replace(/\s+/g, '').length;
  const links = (String(html).match(/<a\b/gi) ?? []).length;
  const hasArticle = /<article\b|<main\b/i.test(String(html));
  const genericTitle = /首页|官网|gooood|谷德|设计网/i.test(String(title));
  return textLength < 500 && links >= 20 && (!hasArticle || genericTitle);
}

/**
 * 取域名（小写，**不去 www.**）。
 *
 * 不去 www 是刻意的：站点预设表里键就是 `www.archdaily.com`，
 * 去掉 www 会让所有预设都匹配不上。
 */
export function hostOf(url: string): string {
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(String(url ?? ''));
  if (!m?.[1]) return '';
  const host = m[1].replace(/^[^@]*@/, '').replace(/:\d+$/, '').toLowerCase();
  return host;
}

/**
 * 把相对地址拼成绝对地址。
 *
 * 只处理三种真正常见的形态（绝对、协议相对、站内相对），
 * 不实现完整 RFC 3986 —— 页面里的图片地址不会用到更复杂的形态。
 * 手写而不用 URL：core 不依赖平台全局 API。
 */
export function resolveUrl(src: string, baseUrl: string): string | null {
  const raw = String(src ?? '').trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('//')) {
    const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(baseUrl)?.[1] ?? 'https';
    return `${scheme}:${raw}`;
  }
  const base = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]+)([^?#]*)/i.exec(baseUrl);
  if (!base) return null;
  const origin = base[1]!;
  const basePath = base[2] || '/';
  if (raw.startsWith('/')) return origin + raw;
  const dir = basePath.slice(0, basePath.lastIndexOf('/') + 1) || '/';
  const stack: string[] = [];
  for (const part of (dir + raw).split('/')) {
    if (part === '..') stack.pop();
    else if (part !== '.' && part !== '') stack.push(part);
  }
  return `${origin}/${stack.join('/')}`;
}

/** 抓取候选图：与 images.ts 的 ImageCandidate 不同，这里 context 已是纯文本。 */
export interface CrawledImage {
  src: string;
  alt: string;
  /** 已转成纯文本的前后文（各截 180 字）。 */
  context: string;
}

/**
 * 抽出可用的图片候选。
 *
 * 三件事在这里一起做，因为它们互相依赖：站点预设决定抽哪些标签、
 * 抽出来的相对地址要按页面地址解析、前后文要转成纯文本才能参与归类打分。
 */
export function absoluteImageList(html: string, baseUrl: string): CrawledImage[] {
  const host = hostOf(baseUrl);
  const preset = presetFor(host);
  const allowed = allowedImageHosts(host);
  const seen = new Set<string>();
  const out: CrawledImage[] = [];

  for (const item of extractImageUrls(html, { pickTag: preset.pickTag })) {
    const href = resolveUrl(item.src, baseUrl);
    if (!href) continue;
    if (!/^https?:/i.test(href)) continue;
    // 只保留常见位图格式，避免把 svg 图标当案例图
    if (/\.(svg|ico)(\?|$)/i.test(href)) continue;
    // 站点声明了自家图片域名时，只收那些域名（第三方统计像素要排掉）
    if (allowed && allowed.length > 1) {
      const imgHost = hostOf(href);
      const okHost = allowed.includes('*') ? allowed.slice(1).some((h) => imgHost === h || imgHost.endsWith('.' + h)) : true;
      if (allowed.slice(1).length && !okHost) continue;
    }
    const key = href.split('?')[0]!;
    if (seen.has(key)) continue;
    seen.add(key);
    // 前后文在这里转纯文本：images 模块不该依赖 htmlToText。
    const context = item.context
      ? `${htmlToText(item.context.before).slice(-180)} ${htmlToText(item.context.after).slice(0, 180)}`
          .replace(/\s+/g, ' ')
          .trim()
      : '';
    out.push({ src: href, alt: item.alt || '', context });
    if (out.length >= 24) break;
  }
  return out;
}