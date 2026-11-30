// 应用装配：API 分发 + 静态前端 + 统一错误处理。
import { createServer } from 'node:http';
import { createServer as createProbeServer } from 'node:net';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { config } from './config.mjs';
import { buildRouter } from './routes.mjs';
import { applySecurityHeaders, HttpError, mimeOf, resolveInside, sendJson, sendText } from './http.mjs';
import { rejectReason } from './security/localhost.mjs';
import { runHandler } from './router.mjs';
import { stat } from 'node:fs/promises';

const pkg = JSON.parse(readFileSync(path.join(config.root, 'package.json'), 'utf8'));
const VERSION = pkg.version || '1.0.0';
const router = buildRouter({ version: VERSION });

async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    throw new HttpError(405, '该路径只支持 GET', 'method_not_allowed');
  }
  let rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let file;
  try {
    file = resolveInside(config.clientDir, rel);
    const info = await stat(file);
    if (info.isDirectory()) {
      file = path.join(file, 'index.html');
    }
  } catch {
    // 没有扩展名的路径交给前端路由（当前用 hash 路由，保留这条兜底）
    if (path.extname(rel)) throw new HttpError(404, '文件不存在', 'not_found');
    file = path.join(config.clientDir, 'index.html');
  }
  let data;
  try {
    data = readFileSync(file);
  } catch {
    throw new HttpError(404, '前端文件缺失', 'not_found');
  }
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, {
    'Content-Type': mimeOf(file),
    'Content-Length': data.length,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'no-cache',
  });
  res.end(req.method === 'HEAD' ? undefined : data);
}

export function createApp() {
  return async function handler(req, res) {
    applySecurityHeaders(res);
    // 只给本机用：非本机 Host 直接拒（DNS 重绑定），跨站非 GET 也拒。
    const denied = rejectReason(req);
    if (denied) {
      return sendJson(res, 403, { error: denied, code: 'not_local' });
    }
    let url;
    try {
      url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    } catch {
      return sendText(res, 400, '请求地址无效');
    }

    try {
      if (url.pathname.startsWith('/api/')) {
        const matched = router.match(req.method, url.pathname);
        if (!matched) throw new HttpError(404, `未找到接口 ${req.method} ${url.pathname}`, 'not_found');
        const ctx = { req, res, params: matched.params, query: url.searchParams, url };
        await runHandler(matched.handler, ctx, res);
        return;
      }
      await serveStatic(req, res, url.pathname);
    } catch (err) {
      // AiError 带 status（402 额度不足、429 限流、401 令牌失效），
      // 只认 HttpError 会把这些全变成 500，前端就没法给针对性提示。
      const known = err instanceof HttpError || (typeof err?.status === 'number' && err.status >= 400 && err.status < 600);
      const status = err instanceof HttpError ? err.status : (known ? err.status : 500);
      const message = known ? err.message : '服务器内部错误';
      if (!(err instanceof HttpError)) console.error('[error]', err);
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (status === 413) res.setHeader('Connection', 'close');
      sendJson(res, status, {
        error: message,
        code: err.code || (status === 500 ? 'internal' : 'error'),
        ...(err.details ? { details: err.details } : {}),
      });
    }
  };
}

// 端口被占时，往下找几个空端口，把可用的那个直接告诉用户。
function findFreePort(start, host, tries = 20) {
  return new Promise((resolve) => {
    let port = start;
    const attempt = () => {
      if (port >= start + tries) return resolve(0);
      const probe = createProbeServer();
      probe.once('error', () => { port += 1; attempt(); });
      probe.once('listening', () => {
        const found = port;
        probe.close(() => resolve(found));
      });
      probe.listen(port, host);
    };
    attempt();
  });
}

export function startServer({ port = config.port, host = config.host } = {}) {
  const server = createServer(createApp());
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`端口 ${port} 已被占用。`);
      findFreePort(port + 1, host, 20).then((free) => {
        console.error(free ? `可用：ARCHAI_PORT=${free} npm start` : '附近端口也被占用，请自行指定 ARCHAI_PORT。');
        process.exit(1);
      });
      return;
    }
    console.error(err);
  });
  server.listen(port, host, () => {
    const addr = server.address();
    console.log(`ArchAI Studio ${VERSION}`);
    console.log(`  本地地址  http://${host}:${addr.port}`);
    console.log(`  数据目录  ${config.dataDir}`);
    if (host === '0.0.0.0') console.log('  注意：正在监听所有网卡，局域网内其他设备也可访问。');
  });
  return server;
}
