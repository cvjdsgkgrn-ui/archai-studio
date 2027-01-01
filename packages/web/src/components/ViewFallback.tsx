// 路由与阶段懒加载过渡骨架：沿用暖纸/暗色 HUD 语义令牌，避免白屏闪烁。
export function ViewFallback({
  label = '正在加载工作台…',
  compact = false,
}: {
  label?: string;
  compact?: boolean;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={compact ? 'p-3' : 'mx-auto w-full max-w-[1360px] px-4 py-6 sm:px-6'}
    >
      <div className="rounded-2xl border border-line bg-surface/85 p-5 shadow-card">
        <div className="flex items-center gap-2.5 text-xs text-muted">
          <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
          <span>{label}</span>
        </div>
        <div className={`mt-4 grid gap-3 ${compact ? 'grid-cols-1' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
          <div className="h-24 animate-pulse rounded-xl bg-surface-2" />
          {compact ? null : <div className="h-24 animate-pulse rounded-xl bg-surface-2" />}
          {compact ? null : <div className="hidden h-24 animate-pulse rounded-xl bg-surface-2 lg:block" />}
        </div>
      </div>
    </div>
  );
}
