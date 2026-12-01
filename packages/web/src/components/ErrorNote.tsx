import { ApiError } from '../lib/api.js';

/**
 * 错误显示。
 *
 * 三条原则：
 *   1. **显示后端原文**：后端已经把原因写到可操作粒度（「账号令牌无效」不是「请求失败」）
 *   2. 断网单独说：告诉用户去启动服务，而不是让他刷新十次
 *   3. 不知道的错就把 message 打出来，别吞掉
 */
export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const isApi = error instanceof ApiError;
  const message = error instanceof Error ? error.message : String(error);
  const offline = isApi && error.code === 'offline';

  return (
    <div
      className={`rounded-md border px-3 py-2 text-xs leading-relaxed ${
        offline ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-red-200 bg-red-50 text-red-900'
      }`}
    >
      {message}
      {isApi && error.status ? <span className="ml-2 opacity-60">HTTP {error.status}</span> : null}
    </div>
  );
}
