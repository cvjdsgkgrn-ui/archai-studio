// 极简路由：只支持 GET/POST/PATCH/DELETE/HEAD 与 :param。
import { HttpError, sendJson } from './http.mjs';

export class Router {
  constructor() {
    this.routes = [];
  }

  add(method, pattern, handler) {
    this.routes.push({ method, segments: pattern.split('/').filter(Boolean), handler });
    return this;
  }

  get(p, h) { return this.add('GET', p, h); }
  post(p, h) { return this.add('POST', p, h); }
  put(p, h) { return this.add('PUT', p, h); }
  patch(p, h) { return this.add('PATCH', p, h); }
  delete(p, h) { return this.add('DELETE', p, h); }

  match(method, pathname) {
    const parts = pathname.split('/').filter(Boolean);
    for (const route of this.routes) {
      const m = method === 'HEAD' ? 'GET' : method;
      if (route.method !== m) continue;
      if (route.segments.length !== parts.length) continue;
      const params = {};
      let ok = true;
      for (let i = 0; i < route.segments.length; i += 1) {
        const seg = route.segments[i];
        if (seg.startsWith(':')) params[seg.slice(1)] = parts[i];
        else if (seg !== parts[i]) { ok = false; break; }
      }
      if (ok) return { handler: route.handler, params };
    }
    return null;
  }
}

export function intParam(value, name = 'id') {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw new HttpError(400, `${name} 必须是正整数`, 'bad_param');
  }
  return n;
}

// handler 返回普通对象时自动序列化为 JSON；返回 rawResponse 时按原样输出。
export async function runHandler(handler, ctx, res) {
  const result = await handler(ctx);
  if (res.writableEnded || res.headersSent) return;
  if (result && result.__raw) {
    res.writeHead(200, {
      'Content-Type': result.type,
      ...result.extra,
    });
    return res.end(Buffer.isBuffer(result.body) ? result.body : Buffer.from(String(result.body), 'utf8'));
  }
  if (result === undefined) return res.end();
  return sendJson(res, 200, result);
}
