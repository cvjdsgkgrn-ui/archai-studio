import type { ReactNode } from 'react';

/**
 * 页面级标题。
 *
 * 所有主页面共用同一个结构：可选的小标号 → 标题 → 说明 → 右侧动作。
 * 这样「标题多大、说明多宽、按钮在哪」不用每个页面各写一套。
 */
export function PageHead({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
      <div className="min-w-0">
        {eyebrow ? <div className="eyebrow mb-2">{eyebrow}</div> : null}
        <h1 className="m-0 text-[22px] leading-tight font-semibold tracking-[-0.03em] text-ink sm:text-[26px]">
          {title}
        </h1>
        {description ? <p className="mt-2 max-w-[680px] text-[12.5px] leading-relaxed text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2 sm:ml-auto">{actions}</div> : null}
    </div>
  );
}
