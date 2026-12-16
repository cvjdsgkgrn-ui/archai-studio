// 静态文件托管：在前端产物目录上挂 Fastify 的 notFoundHandler。
//
// 为什么不放 onModuleInit：Nest 自己在 app.init() 时注册 notFoundHandler，
// 模块初始化阶段注册会撞「already set」。必须等 init 之后再挂。
//
// 三条约束：
//   1. 只托管一个已知根目录，不接受任意路径 —— 否则 `../` 就能读到数据目录
//   2. /api 与 /docs 前缀永不回退到 index.html：API 404 必须仍是 JSON 404
//   3. 带扩展名但文件不存在时是真 404，不回退 HTML
//      （否则 /assets/x.js 拼错时浏览器拿到 HTML，报 Unexpected token '<'）
import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * 前端产物目录。
 *
 * **顺序很重要**：新栈的构建产物必须排在 legacy 的 client/ 前面。
 * 我一开始把 client/ 放第一，结果 npm start 起来服务的是旧前端 ——
 * 后端是新的、界面是老的，看起来"能跑"，实际交付的是半成品。
 *
 * env 覆盖留给特殊场景（桌面壳、自定义部署），日常不用设。
 */
export function resolveClientDir(root: string): string {
  const explicit = process.env.ARCHAI_CLIENT_DIR;
  if (explicit) return explicit;
  const preferred = path.join(root, 'packages', 'web', 'dist');
  if (existsSync(path.join(preferred, 'index.html'))) return preferred;
  // 新前端还没构建时才回落到 legacy，并让调用方知道自己在用旧界面
  return path.join(root, 'client');
}

/**
 * 把 URL 解析成一个确定存在的文件。
 * 返回 null 表示：路径越界、或要的是静态资源但不存在（此时不该回退 HTML）。
 */
function resolveFile(root: string, rawUrl: string): { file: string } | null {
  const url = rawUrl.split('?')[0]!.split('#')[0]!;
  let decoded: string;
  try {
    decoded = decodeURIComponent(url);
  } catch {
    // 半截转义（如单独的 %）会让 decodeURIComponent 抛 URIError，
    // 按原文处理即可 —— 它本来就匹配不到任何文件。
    decoded = url;
  }

  const candidate = path.resolve(root, `.${path.posix.normalize(decoded)}`);
  // 越界保护：解析后必须仍在 root 之内。
  const rel = path.relative(root, candidate);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;

  if (existsSync(candidate) && statSync(candidate).isFile()) return { file: candidate };

  // 要的是静态资源（有扩展名）但不存在 → 真 404，不要回退成 HTML。
  if (path.extname(candidate)) return null;

  // 其余视为前端路由，回退 index.html。
  const index = path.join(root, 'index.html');
  return existsSync(index) ? { file: index } : null;
}
export function mountStatic(instance: FastifyInstance, root: string): void {
  if (!existsSync(root)) return;

  // 用通配路由而不是 setNotFoundHandler：Fastify 每个 prefix 只允许一个
  // notFoundHandler，而 Nest 在 app.init() 里已经注册了自己的那份，
  // 再设会直接抛 "Not found handler already set"。
  // 通配路由在 find-my-way 里优先级最低，静态路由（/api/v1/...）永远先匹配。
  instance.route({
    method: ['GET', 'HEAD'],
    url: '/*',
    handler: (request, reply) => {
      // API 与文档路径保持原有 404 形状 —— 前端靠状态码判断，收到 HTML 会解析失败。
      if (request.url.startsWith('/api/') || request.url.startsWith('/docs')) {
        void reply.status(404).send({ error: '接口不存在', code: 'not_found' });
        return;
      }

      const decided = resolveFile(root, request.url);
      if (!decided) {
        void reply.status(404).send({ error: '未找到', code: 'not_found' });
        return;
      }
      void readFile(decided.file)
        .then((buf) =>
          reply
            .status(200)
            .header(
              'Content-Type',
              MIME[path.extname(decided.file).toLowerCase()] ?? 'application/octet-stream',
            )
            .header('Content-Length', String(buf.length))
            .header('X-Content-Type-Options', 'nosniff')
            .header('X-Frame-Options', 'DENY')
            .header('Referrer-Policy', 'no-referrer')
            .header(
              'Content-Security-Policy',
              "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
            )
            // index.html 不缓存（换版本要立刻生效）；带 hash 的产物可长缓存
            .header(
              'Cache-Control',
              decided.file.endsWith('index.html')
                ? 'no-store'
                : 'public, max-age=31536000, immutable',
            )
            .send(buf),
        )
        .catch(() => reply.status(404).send({ error: '未找到', code: 'not_found' }));
    },
  });
}