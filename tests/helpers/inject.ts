import type { NestFastifyApplication } from '@nestjs/platform-fastify';

export interface InjectResult {
  status: number;
  /** 兼容旧断言的别名（与 status 同值）。 */
  statusCode: number;
  /** 解析后的 JSON；非 JSON 响应为 null。 */
  body: unknown;
  /** 兼容旧断言的别名：原始文本。二进制场景用 raw。 */
  payload: string;
  headers: Record<string, unknown>;
  /** 二进制响应（zip / 图片）读这个，不要读 body。 */
  raw: Buffer;
}

/**
 * 起一次请求并归一化结果。
 *
 * 为什么抽出来：这段模板在 11 个 e2e 文件里各写了一遍，
 * 且每份都触发同一个 lint 规则（let 初值必被两分支覆盖）。
 * 重复出现的同一个 lint 命中说明缺一个抽象，不是十一处笔误。
 *
 * 两个容易踩的点都封在这里：
 *   - 非 JSON 响应不能硬 JSON.parse（会抛，而不是返回 null）
 *   - light-my-request 的二进制内容在 rawPayload，不在 payload
 */
export async function inject(
  app: NestFastifyApplication,
  method: string,
  url: string,
  payload?: unknown,
  headers: Record<string, string> = {},
): Promise<InjectResult> {
  const res = await app.inject({ method: method as never, url, payload, headers });

  let body: unknown;
  try {
    body = res.payload ? JSON.parse(res.payload) : null;
  } catch {
    // 二进制或非 JSON：调用方应该读 raw，body 保持 null 而不是半截字符串
    body = null;
  }

  const raw = (res as unknown as { rawPayload?: Buffer }).rawPayload;
  return {
    status: res.statusCode,
    statusCode: res.statusCode,
    body,
    payload: res.payload ?? '',
    headers: res.headers as Record<string, unknown>,
    raw: raw ?? Buffer.from(res.payload ?? '', 'utf8'),
  };
}

/**
 * 从 zip 的本地文件头里读出条目名（store 模式，顺序即写入顺序）。
 *
 * 断言「包里没有某个文件」时必须查条目名，不能对整份字节搜字符串：
 * README 正文里可能出现那个词（说明「包里没有它」），搜字符串会误报。
 */
export function zipEntryNames(raw: Buffer): string[] {
  const names: string[] = [];
  for (let i = 0; i + 30 < raw.length; i += 1) {
    if (raw[i] !== 0x50 || raw[i + 1] !== 0x4b || raw[i + 2] !== 0x03 || raw[i + 3] !== 0x04) continue;
    const nameLen = raw.readUInt16LE(i + 26);
    const start = i + 30;
    names.push(raw.subarray(start, start + nameLen).toString('utf8'));
  }
  return names;
}
