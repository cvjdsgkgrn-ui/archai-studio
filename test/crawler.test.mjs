// 抓取解析测试：正文、标题、图片解析都要能脱离网络单独验证。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.ARCHAI_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'archai-unit-crawl-'));

const {
  decodeEntities, htmlToText, extractTitle, extractContent, absoluteImageList, looksLikeIndexPage,
} = await import('../server/src/services/crawler.mjs');

const PAGE = `<!doctype html><html><head>
<title>示例剧场 / 某事务所</title>
<meta property="og:title" content="街角剧场">
<meta name="description" content="一个把剧场抬起来的方案">
</head><body>
<nav>首页 / 项目 / 联系</nav>
<article>
  <h1>街角剧场</h1>
  <p>建筑位于城市街角，南侧临街，&nbsp;底层架空。</p>
  <p>总建筑面积约 1800 m<sup>2</sup>。</p>
  <img src="/images/a.jpg" alt="总平面图">
  <img data-src="https://cdn.example.com/b.jpg" alt="室内中庭">
  <img src="data:image/gif;base64,R0lGOD" alt="占位">
  <script>var x = 1;</script>
</article>
<footer>© 2026</footer>
</body></html>`;

test('解码常见 HTML 实体', () => {
  assert.equal(decodeEntities('a&amp;b&nbsp;c&#65;&#x42;'), 'a&b cAB');
  assert.equal(decodeEntities('&ldquo;引用&rdquo;'), '“引用”');
});

test('越界码点不会让整页解析崩掉', () => {
  // String.fromCodePoint(0x110000) 会抛 RangeError，一个畸形实体就能打断抓取
  assert.equal(decodeEntities('A&#x110000;B'), 'A&#x110000;B');
  assert.equal(decodeEntities('A&#9999999999;B'), 'A&#9999999999;B');
  assert.equal(decodeEntities('A&#0;B'), 'A&#0;B');
  assert.equal(decodeEntities('&#xD800;'), '\ufffd', '代理区码点替换成替换符，不能留半个字符');
  assert.equal(htmlToText('<p>x&#x110000;y</p>'), 'x&#x110000;y');
});

test('htmlToText 去标签并保留段落', () => {
  const text = htmlToText('<p>第一段</p><p>第二段</p><script>bad()</script>');
  assert.ok(text.includes('第一段'));
  assert.ok(text.includes('第二段'));
  assert.ok(!text.includes('bad()'));
});

test('标题优先取 og:title', () => {
  assert.equal(extractTitle(PAGE), '街角剧场');
  assert.equal(extractTitle('<title>只有 title</title>'), '只有 title');
});

test('正文优先取 article，排除导航与页脚', () => {
  const content = extractContent(PAGE);
  assert.ok(content.includes('南侧临街'));
  assert.ok(content.includes('1800'));
  assert.ok(!content.includes('首页 / 项目'));
  assert.ok(!content.includes('© 2026'));
  assert.ok(content.length < PAGE.length);
});

test('图片地址解析为绝对地址，过滤 data: 与 svg', () => {
  const list = absoluteImageList(PAGE, 'https://www.example.com/work/1');
  const urls = list.map((i) => i.src);
  assert.ok(urls.includes('https://www.example.com/images/a.jpg'));
  assert.ok(urls.includes('https://cdn.example.com/b.jpg'));
  assert.ok(!urls.some((u) => u.startsWith('data:')));
  assert.equal(list.find((i) => i.src.endsWith('a.jpg')).alt, '总平面图');
});

test('图片列表去重且限制数量', () => {
  const html = Array.from({ length: 40 }, (_, i) => `<img src="/x/${i % 10}.jpg?v=${i}">`).join('');
  const list = absoluteImageList(html, 'https://example.com/');
  assert.ok(list.length <= 10, '同一张图不应重复计入');
});


test('首页/列表页被识别，文章页不被误杀', () => {
  const nav = Array.from({ length: 24 }, (_, index) => `<a href="/p/${index}">项目 ${index}</a>`).join('');
  const index = looksLikeIndexPage({
    html: `<html><body><nav>${nav}</nav><h1>谷德设计网</h1><p>gooood 首页</p></body></html>`,
    content: '谷德设计网 gooood 首页',
    title: '谷德设计网 - gooood',
  });
  assert.equal(index, true);

  const articleText = '建筑'.repeat(400);
  const article = looksLikeIndexPage({
    html: `<html><body><article><h1>街角小剧场</h1><p>${articleText}</p></article></body></html>`,
    content: articleText,
    title: '街角小剧场 | gooood',
  });
  assert.equal(article, false, '文章页被误判成列表页');
});
