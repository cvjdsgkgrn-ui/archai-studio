// API 客户端：唯一出口。所有视图都通过它说话。
//
// 与 legacy client/js/api.mjs 的两处差别：
//   1. 错误统一成 ApiError（带 status / code），前端按 code 分支而不是猜文案
//   2. 响应类型显式声明：后端返回的形状变了，编译期就能发现
//
// 铁律：**前端不自己算数**。面积、层高、GFA 全部来自后端，界面只负责显示。

const BASE = '/api/v1';

interface CachedAsset<T> {
  etag: string;
  asset: T;
}

const assetCache = new Map<string, CachedAsset<unknown>>();

function assetCacheKey(projectId: number, layerId: string): string {
  return `${projectId}/${layerId}`;
}

/** 读底图资产：只有可见图层才会走到这里；命中 ETag 时 304 复用内存里的几何。 */
export async function fetchSiteLayerAsset<T>(
  projectId: number,
  layerId: string,
  signal?: AbortSignal,
): Promise<T> {
  const key = assetCacheKey(projectId, layerId);
  const cached = assetCache.get(key);
  const headers: Record<string, string> = {};
  if (cached) headers['If-None-Match'] = cached.etag;

  let res: Response;
  try {
    res = await fetch(
      `${BASE}/projects/${projectId}/site/layers/${encodeURIComponent(layerId)}/asset`,
      { signal, headers },
    );
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(OFFLINE_HINT, 0, 'offline');
  }

  if (res.status === 304 && cached) return cached.asset as T;
  const data = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    const shaped = data as { error?: string; code?: string } | null;
    throw new ApiError(shaped?.error || `底图资产读取失败（${res.status}）`, res.status, shaped?.code);
  }
  const etag = res.headers.get('ETag') ?? res.headers.get('etag');
  if (etag) assetCache.set(key, { etag, asset: data });
  return data as T;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(message: string, status: number, code = 'error') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/** 断网时的提示：说清「该做什么」，而不是一句「请求失败」。 */
const OFFLINE_HINT = '连不上本地服务：确认本地服务（npm start / 桌面端）正在运行，然后刷新页面';

async function request<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    signal?: AbortSignal;
    headers?: Record<string, string>;
  } = {},
): Promise<T> {
  const { method = 'GET', body, signal, headers } = options;
  const reqHeaders: Record<string, string> = { ...(headers ?? {}) };
  const init: RequestInit = { method, signal, headers: reqHeaders };
  if (body !== undefined) {
    reqHeaders['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetch(BASE + path, init);
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(OFFLINE_HINT, 0, 'offline');
  }

  // 后端错误形状是 { error, code }；成功响应才按 T 解析。
  const data = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    const shaped = data as { error?: string; code?: string } | null;
    throw new ApiError(shaped?.error || `请求失败（${res.status}）`, res.status, shaped?.code);
  }
  return data as T;
}

import type { AgentStreamEvent } from './types.js';

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal }),
  post: <T>(path: string, body: unknown = {}, headers?: Record<string, string>) =>
    request<T>(path, { method: 'POST', body, headers }),
  patch: <T>(path: string, body: unknown = {}) => request<T>(path, { method: 'PATCH', body }),
  put: <T>(path: string, body: unknown = {}, headers?: Record<string, string>) =>
    request<T>(path, { method: 'PUT', body, headers }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};

/** SSE 流式运行 Agent：逐步回调 start / step / done / error，支持 AbortSignal 随时取消。 */
export async function streamAgent(
  input: {
    projectId: number | null;
    sessionId?: number | null;
    question: string;
    attachmentIds?: number[];
    allowWrite?: boolean;
    allowOfflineTools?: boolean;
    stage?: string;
    history?: { role: 'user' | 'assistant'; content: string }[];
  },
  onEvent: (event: AgentStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/agent/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(OFFLINE_HINT, 0, 'offline');
  }

  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
    throw new ApiError(data?.error || `请求失败（${res.status}）`, res.status, data?.code);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new ApiError('浏览器不支持流式读取响应', 500, 'no_stream');

  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  const dispatchFrame = (frame: string) => {
    const lines = frame.split(/\r?\n/);
    let dataLine = '';
    for (const line of lines) {
      if (line.startsWith('data:')) {
        dataLine += line.slice(5).trim();
      }
    }
    if (!dataLine) return;
    try {
      const parsed = JSON.parse(dataLine) as AgentStreamEvent;
      onEvent(parsed);
    } catch {
      /* 忽略格式不完整帧 */
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx = buffer.indexOf('\n\n');
    while (idx >= 0) {
      const frame = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      if (frame.trim()) dispatchFrame(frame);
      idx = buffer.indexOf('\n\n');
    }
  }
  if (buffer.trim()) dispatchFrame(buffer);
}

/** 供 <a download> 与 <img src> 用的同源地址。不经过 fetch，浏览器直接取。 */
export const fileUrl = {
  // 导出统一走 Linework 冷灰配色，和界面同一套；几何仍是后端原图。
  zoningSvg: (id: number) => `${BASE}/zonings/${id}/svg?theme=linework`,
  massingObj: (id: number, mode?: 'envelope') =>
    `${BASE}/massings/${id}/obj${mode ? `?mode=${mode}` : ''}`,
  massingAxo: (id: number) => `${BASE}/massings/${id}/axo?theme=linework`,
  massingSection: (id: number, dir?: 'ns' | 'ew') =>
    `${BASE}/massings/${id}/section?${dir ? `dir=${dir}&` : ''}theme=linework`,
  massingDxf: (id: number) => `${BASE}/massings/${id}/dxf`,
  massingIfc: (id: number) => `${BASE}/massings/${id}/ifc`,
  massing3dm: (id: number) => `${BASE}/massings/${id}/3dm`,
  massingFacadeObj: (id: number, style?: string) =>
    `${BASE}/massings/${id}/facade.obj${style ? `?style=${style}` : ''}`,
  image: (id: number) => `${BASE}/images/${id}/file`,
  caseImageProxy: (url: string) => `${BASE}/cases/image-proxy?url=${encodeURIComponent(url)}`,
  attachment: (id: number) => `${BASE}/attachments/${id}/file`,
  siteMapTile: (
    source: 'osm' | 'satellite' | 'custom',
    z: number,
    x: number,
    y: number,
    customTemplate?: string,
  ) => {
    const params = new URLSearchParams({
      source,
      z: String(z),
      x: String(x),
      y: String(y),
    });
    if (source === 'custom' && customTemplate?.trim()) {
      params.set('template', customTemplate.trim());
    }
    return `${BASE}/site-map/tile?${params.toString()}`;
  },
};

export interface SiteMapSearchItem {
  lat: number;
  lng: number;
  displayName: string;
  source: 'nominatim' | 'builtin';
}

export interface SiteMapConfig {
  customTileUrl: string;
  hasEnvCustomTile: boolean;
  activeSource: 'settings' | 'env' | 'none';
  adminRequired: boolean;
}

export interface SiteMapTestResult {
  ok: boolean;
  latencyMs: number;
  bytes?: number;
  contentType?: string;
  error?: string;
}

function adminHeaders(adminToken?: string): Record<string, string> | undefined {
  const token = adminToken?.trim();
  return token ? { 'X-Archai-Admin-Token': token } : undefined;
}

export function searchSiteMap(query: string): Promise<{ results: SiteMapSearchItem[] }> {
  return api.get<{ results: SiteMapSearchItem[] }>(
    `/site-map/search?q=${encodeURIComponent(query)}`,
  );
}

export function getSiteMapConfig(): Promise<SiteMapConfig> {
  return api.get<SiteMapConfig>('/site-map/config');
}

export function saveSiteMapConfig(
  customTileUrl: string,
  adminToken?: string,
): Promise<SiteMapConfig> {
  return api.put<SiteMapConfig>('/site-map/config', { customTileUrl }, adminHeaders(adminToken));
}

export function testSiteMapTile(
  source: 'osm' | 'satellite' | 'custom',
  template?: string,
  adminToken?: string,
): Promise<SiteMapTestResult> {
  return api.post<SiteMapTestResult>(
    '/site-map/test',
    { source, template },
    adminHeaders(adminToken),
  );
}

export type BriefExtractEngine =
  | 'plain-text'
  | 'pdf-text'
  | 'pdf-scan'
  | 'docx-xml'
  | 'vision-ai'
  | 'macos-vision'
  | 'tesseract';

export interface BriefExtractResult {
  attachment?: { id: number; name: string; kind: string; url: string; size: number };
  text: string;
  engine: BriefExtractEngine;
  model?: string;
  needsPageOcr?: boolean;
  warning?: string;
}

export interface OcrStatusResult {
  ready: boolean;
  preferredEngine: 'vision-ai' | 'macos-vision' | 'tesseract' | 'none';
  engines: {
    visionAi: { available: boolean };
    macosVision: { available: boolean };
    tesseract: { available: boolean };
  };
  hint: string;
}

/** 探测当前服务端可用的图片 / 扫描件 OCR 引擎状态。 */
export function getOcrStatus(): Promise<OcrStatusResult> {
  return api.get<OcrStatusResult>('/attachments/ocr/status');
}

function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result ?? '');
      const comma = s.indexOf(',');
      resolve(comma >= 0 ? s.slice(comma + 1) : s);
    };
    reader.onerror = () => reject(new Error('文件读取失败'));
    reader.readAsDataURL(file);
  });
}

/** 上传任务书文档或图片（PDF / DOCX / PNG / JPG / TXT）并由后端提取文字或执行 OCR。 */
export async function extractBriefFile(
  projectId: number,
  file: File | Blob,
  options: { name?: string; hint?: string } = {},
): Promise<BriefExtractResult> {
  const data = await fileToBase64(file);
  const name = options.name || (file instanceof File ? file.name : 'brief-upload.png');
  const mime = file.type || undefined;
  return api.post<BriefExtractResult>(`/projects/${projectId}/brief/extract`, {
    name,
    mime,
    data,
    hint: options.hint,
  });
}

export type DiscoverySourceId =
  | 'archdaily-cn'
  | 'archdaily-en'
  | 'gooood'
  | 'dezeen'
  | 'architizer'
  | 'builtin'
  | 'custom';

export interface CaseDiscoveryCandidate {
  id: string;
  title: string;
  url: string;
  source: string;
  sourceId: DiscoverySourceId;
  coverUrl: string;
  summary: string;
  categoryShape: string;
  categoryFunction: string;
  score: number;
  matchReason: string;
  tags: string[];
  architect?: string;
  location?: string;
  area?: string;
  year?: string;
  massingStrategy?: string;
  circulationStrategy?: string;
  facadeStrategy?: string;
  takeaways?: string;
  alreadyAdopted?: boolean;
}

export interface SourceCrawlStatus {
  sourceId: DiscoverySourceId;
  label: string;
  status: 'ok' | 'blocked' | 'empty' | 'error';
  count: number;
  browserUrl: string;
  message?: string;
}

export interface DiscoverCasesResult {
  candidates: CaseDiscoveryCandidate[];
  sourceStatuses: SourceCrawlStatus[];
  usedFallback: boolean;
}

export function discoverCasesApi(
  projectId: number,
  input: {
    keywordsZh: string[];
    keywordsEn: string[];
    stylePrompt?: string;
    sources: DiscoverySourceId[];
    customUrls?: string[];
  },
): Promise<DiscoverCasesResult> {
  return api.post<DiscoverCasesResult>(`/projects/${projectId}/cases/discover`, input);
}

export function adoptCasesApi(
  projectId: number,
  candidates: Partial<CaseDiscoveryCandidate>[],
): Promise<{ adopted: unknown[]; skipped: number }> {
  return api.post<{ adopted: unknown[]; skipped: number }>(`/projects/${projectId}/cases/adopt`, {
    candidates,
  });
}

export interface ImageGenStatus {
  provider: 'disabled' | 'openai' | 'gemini';
  model: string;
  size: string;
  quality: string;
  useReferenceImage: boolean;
  reuseAiKey: boolean;
  hasKey: boolean;
  ready: boolean;
  hint: string;
}

export interface AiRenderImageResult {
  imageBase64: string;
  mime: string;
  model: string;
  provider: 'disabled' | 'openai' | 'gemini';
  usedReferenceImage: boolean;
  revisedPrompt?: string;
  fallbackNote?: string;
}

export function renderAiImage(input: {
  prompt: string;
  referenceImageBase64?: string;
  referenceMime?: string;
  size?: string;
  quality?: string;
}): Promise<AiRenderImageResult> {
  return api.post<AiRenderImageResult>('/ai/render-image', input);
}

/** 触发浏览器下载。用 <a download> 而不是 fetch+blob，省一次内存拷贝。 */
export function download(url: string, filename?: string): void {
  const a = document.createElement('a');
  a.href = url;
  if (filename) a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
