// HTTP 基础设施：统一错误、请求体读取（带硬上限）、响应输出、静态文件。
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';

export class HttpError extends Error {
  constructor(status, message, code = 'error', details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (msg, details) => new HttpError(400, msg, 'bad_request', details);
export const notFound = (msg = '未找到') => new HttpError(404, msg, 'not_found');
export const tooLarge = (msg) => new HttpError(413, msg, 'payload_too_large');

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  // 前端只用同源脚本与内联 SVG，不加载外部资源
  'Content-Security-Policy': [
    "default-src 'self'",
    "img-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline'",
    "script-src 'self'",
    "connect-src 'self'",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'self'",
  ].join('; '),
};

export function applySecurityHeaders(res) {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
}

// 允许浏览器内联渲染的类型；其余类型走 sendFile 时强制 attachment。
const SAFE_INLINE = /^(?:image\/(?:png|jpeg|jpg|webp|gif|avif)|application\/pdf|text\/plain)\b/i;

export function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export function sendText(res, status, body, type = 'text/plain; charset=utf-8', extra = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
    ...extra,
  });
  res.end(buf);
}

export function sendBuffer(res, status, buf, type, extra = {}) {
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': buf.length,
    ...extra,
  });
  res.end(buf);
}

export function rawResponse(body, type, extra = {}) {
  return { __raw: true, body, type, extra };
}

export function downloadResponse(body, filename, type) {
  const encoded = encodeURIComponent(filename).replace(/['()]/g, escape);
  return rawResponse(body, type, {
    'Content-Disposition': `attachment; filename="file"; filename*=UTF-8''${encoded}`,
    'Cache-Control': 'no-store',
  });
}

// 读取请求体，超过上限后停止缓存但继续读完，保证能正常返回 413 而不是直接断开连接。
export function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooBig = false;
    let done = false;

    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        tooBig = true;
        chunks.length = 0;
        // 极端体积直接断开，避免被慢速超大请求占住连接
        if (size > limit * 8) {
          done = true;
          req.destroy();
          reject(tooLarge(`请求体超过上限 ${(limit / 1024 / 1024).toFixed(1)} MB`));
        }
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (done) return;
      done = true;
      if (tooBig) {
        reject(tooLarge(`请求体超过上限 ${(limit / 1024 / 1024).toFixed(1)} MB`));
        return;
      }
      resolve(Buffer.concat(chunks));
    });

    req.on('error', (err) => {
      if (done) return;
      done = true;
      reject(err);
    });
    req.on('aborted', () => {
      if (done) return;
      done = true;
      reject(badRequest('请求被中断'));
    });
  });
}

export async function readJson(req, limit) {
  const type = String(req.headers['content-type'] || '');
  // 先读并做上限检查：超大请求一律 413，不因类型不对而误报 400
  const buf = await readBody(req, limit);
  if (type && !/application\/json/i.test(type)) {
    throw badRequest('请求体必须是 application/json');
  }
  if (!buf.length) return {};
  let parsed;
  try {
    parsed = JSON.parse(buf.toString('utf8'));
  } catch {
    throw badRequest('JSON 解析失败');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw badRequest('请求体必须是 JSON 对象');
  }
  return parsed;
}

export const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.zip': 'application/zip',
  '.obj': 'text/plain; charset=utf-8',
};

export function mimeOf(file) {
  return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

// 把 URL 路径安全地解析到某个根目录内，阻止 ../ 越界。
export function resolveInside(root, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    throw badRequest('路径编码无效');
  }
  if (decoded.includes('\0')) throw badRequest('路径包含非法字符');
  const rel = decoded.replace(/^\/+/, '');
  const abs = path.resolve(root, rel);
  const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
  if (abs !== root && !abs.startsWith(rootWithSep)) {
    throw new HttpError(403, '禁止访问该路径', 'forbidden');
  }
  return abs;
}

export async function sendFile(res, file, { download = false, filename = '' } = {}) {
  let info;
  try {
    info = await stat(file);
  } catch {
    throw notFound('文件不存在');
  }
  if (!info.isFile()) throw notFound('不是文件');
  const mime = mimeOf(file);
  // 只有图片/PDF/纯文本允许内联；其余一律强制下载，
  // 避免任何被存成“可执行内容”的文件在浏览器里按同源执行。
  if (!SAFE_INLINE.test(mime)) download = true;
  const headers = {
    'Content-Type': mime,
    'Content-Length': info.size,
    'Cache-Control': download ? 'no-store' : 'private, max-age=300',
  };
  if (download) {
    const name = filename || path.basename(file);
    headers['Content-Disposition'] =
      `attachment; filename="file"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()]/g, escape)}`;
  }
  res.writeHead(200, headers);
  if (res.req.method === 'HEAD') return res.end();
  await pipeline(createReadStream(file), res);
}
