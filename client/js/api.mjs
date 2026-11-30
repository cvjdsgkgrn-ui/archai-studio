// API 客户端：统一错误结构，附件走原始字节上传。
import { offlineHint } from './env.mjs';

const BASE = '/api/v1';

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request(path, { method = 'GET', body, headers = {}, signal } = {}) {
  const opts = { method, headers: { ...headers }, signal };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(BASE + path, opts);
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(offlineHint, 0, 'offline');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(data?.error || `请求失败（${res.status}）`, res.status, data?.code);
  }
  return data;
}

export const api = {
  get: (path) => request(path),
  post: (path, body = {}) => request(path, { method: 'POST', body }),
  patch: (path, body = {}) => request(path, { method: 'PATCH', body }),
  put: (path, body = {}) => request(path, { method: 'PUT', body }),
  del: (path) => request(path, { method: 'DELETE' }),

  async upload(path, file, note = '') {
    const qs = new URLSearchParams({ name: file.name, note });
    const res = await fetch(`${BASE}${path}?${qs}`, {
      method: 'POST',
      headers: {
        'Content-Type': file.type || 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name),
      },
      body: file,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(data?.error || `上传失败（${res.status}）`, res.status);
    return data;
  },
};

// 供 <a download> 与 <img src> 使用的同源地址
export const fileUrl = {
  attachment: (id, download = false) => `${BASE}/attachments/${id}/file${download ? '?download=1' : ''}`,
  attachmentText: (id) => `${BASE}/attachments/${id}/text`,
  image: (id) => `${BASE}/images/${id}/file`,
  massingObj: (id) => `${BASE}/massings/${id}/obj`,
  massingObjEnvelope: (id) => `${BASE}/massings/${id}/obj?mode=envelope`,
  massingAxo: (id) => `${BASE}/massings/${id}/axo`,
  massingSection: (id, dir) => `${BASE}/massings/${id}/section${dir ? `?dir=${dir}` : ''}`,
  massingRules: (id) => `${BASE}/massings/${id}/rules`,
  massingDxf: (id) => `${BASE}/massings/${id}/dxf`,
  massingIfc: (id) => `${BASE}/massings/${id}/ifc`,
  massingExportSummary: (id) => `${BASE}/massings/${id}/export-summary`,
  massingFacade: (id, q) => `${BASE}/massings/${id}/facade${q ? `?${q}` : ''}`,
  massingFacadeObj: (id, q) => `${BASE}/massings/${id}/facade/obj${q ? `?${q}` : ''}`,
  massingFacadeSvg: (id, q) => `${BASE}/massings/${id}/facade/svg${q ? `?${q}` : ''}`,
  zoningSvg: (id) => `${BASE}/zonings/${id}/svg`,
  chainExport: (projectId) => `${BASE}/projects/${projectId}/chain/export`,
  package: (projectId) => `${BASE}/projects/${projectId}/package`,
};
