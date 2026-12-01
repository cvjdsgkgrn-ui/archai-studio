// 图片下载端口：core 不碰网络，抓取与缓存都要注入。
export interface ImageFetcherPort {
  fetchImage(
    url: string,
    options: { timeoutMs: number; maxBytes: number; headers?: Record<string, string> },
  ): Promise<{ ok: boolean; status: number; contentType: string; buffer: Buffer }>;
}
