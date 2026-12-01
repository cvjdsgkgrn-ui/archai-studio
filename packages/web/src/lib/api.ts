// API 客户端：唯一出口。所有视图都通过它说话。
//
// 与 legacy client/js/api.mjs 的两处差别：
//   1. 错误统一成 ApiError（带 status / code），前端按 code 分支而不是猜文案
//   2. 响应类型显式声明：后端返回的形状变了，编译期就能发现
//
// 铁律：**前端不自己算数**。面积、层高、GFA 全部来自后端，界面只负责显示。

const BASE = '/api/v1';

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
const OFFLINE_HINT = '连不上本地服务：确认 npm run start:next 正在运行，然后刷新页面';

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const { method = 'GET', body, signal } = options;
  const init: RequestInit = { method, signal, headers: {} };
  if (body !== undefined) {
    (init.headers as Record<string, string>)['Content-Type'] = 'application/json';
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

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal }),
  post: <T>(path: string, body: unknown = {}) => request<T>(path, { method: 'POST', body }),
  patch: <T>(path: string, body: unknown = {}) => request<T>(path, { method: 'PATCH', body }),
  put: <T>(path: string, body: unknown = {}) => request<T>(path, { method: 'PUT', body }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};

/** 供 <a download> 与 <img src> 用的同源地址。不经过 fetch，浏览器直接取。 */
export const fileUrl = {
  zoningSvg: (id: number) => `${BASE}/zonings/${id}/svg`,
  massingObj: (id: number, mode?: 'envelope') =>
    `${BASE}/massings/${id}/obj${mode ? `?mode=${mode}` : ''}`,
  massingAxo: (id: number) => `${BASE}/massings/${id}/axo`,
  massingSection: (id: number, dir?: 'ns' | 'ew') =>
    `${BASE}/massings/${id}/section${dir ? `?dir=${dir}` : ''}`,
  massingDxf: (id: number) => `${BASE}/massings/${id}/dxf`,
  massingIfc: (id: number) => `${BASE}/massings/${id}/ifc`,
  massingFacadeObj: (id: number, style?: string) =>
    `${BASE}/massings/${id}/facade.obj${style ? `?style=${style}` : ''}`,
  image: (id: number) => `${BASE}/images/${id}/file`,
  attachment: (id: number) => `${BASE}/attachments/${id}/file`,
};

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
