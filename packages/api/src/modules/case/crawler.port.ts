// 网页抓取的实现：走 SSRF 守卫取页面，再用 core 的纯函数提取。
//
// 为什么拆两层：core 负责「HTML → 结构化数据」（可对照测试），
// 这里负责「发请求」（必须过安全网）。混在一起就没办法单独测提取逻辑。
import { Injectable } from '@nestjs/common';
import { absoluteImageList, extractContent, extractTitle, hostOf, looksLikeIndexPage } from '@archai/core';
import { safeFetch } from '../../common/net-guard.js';
import type { AppConfig } from '../../config.js';
import { CONFIG } from '../db/db.tokens.js';
import { Inject } from '@nestjs/common';
import type { CaseCrawlerPort } from './case.ports.js';

@Injectable()
export class HttpCrawler implements CaseCrawlerPort {
  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}

  async fetchCase(url: string) {
    const res = await safeFetch(url, {
      timeoutMs: this.config.fetchTimeoutMs,
      maxBytes: this.config.fetchMaxBytes,
      accept: 'text/html,application/xhtml+xml',
    });
    if (!res.ok) throw new Error(`抓取失败：HTTP ${res.status}`);

    const contentType = String(res.headers.get('content-type') ?? '').toLowerCase();
    // 非网页直接说清楚：把 PDF 当网页解析只会得到一堆乱码
    if (contentType && !/html|text\/plain/.test(contentType)) {
      throw new Error(`该链接不是网页（${contentType.split(';')[0]}），请直接上传文件`);
    }

    const html = res.text;
    const title = extractTitle(html) || url;
    const content = extractContent(html);
    if (!content && !title) throw new Error('页面没有可提取的正文');
    if (looksLikeIndexPage({ html, content, title })) {
      throw new Error(
        '这看起来是列表页/首页，不是单篇文章。请打开具体文章再复制链接（例如标题下的「阅读全文」）。',
      );
    }

    return {
      url: res.url,
      title: title.slice(0, 200),
      source: hostOf(res.url),
      content,
      images: absoluteImageList(html, res.url),
      description: (() => {
        const m = /<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i.exec(html);
        return m?.[1] ? m[1].slice(0, 500) : '';
      })(),
    };
  }
}
