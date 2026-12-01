// 图片下载的实现：走 SSRF 守卫。
//
// 图片地址同样可能是内网（`http://127.0.0.1:4399/admin.png`），
// 所以不能直接用 fetch —— 必须和抓网页走同一道门。
import { Injectable } from '@nestjs/common';
import { safeFetch } from '../../common/net-guard.js';
import type { ImageFetcherPort } from './image.ports.js';

@Injectable()
export class HttpImageFetcher implements ImageFetcherPort {
  async fetchImage(
    url: string,
    options: { timeoutMs: number; maxBytes: number; headers?: Record<string, string> },
  ): Promise<{ ok: boolean; status: number; contentType: string; buffer: Buffer }> {
    const res = await safeFetch(url, {
      timeoutMs: options.timeoutMs,
      maxBytes: options.maxBytes,
      accept: 'image/*',
      headers: options.headers ?? {},
    });
    return {
      ok: res.ok,
      status: res.status,
      contentType: String(res.headers.get('content-type') ?? ''),
      buffer: res.buffer,
    };
  }
}
