import type { ReactNode } from 'react';

type Tone = 'info' | 'warn' | 'error' | 'ok';

const TONE: Record<Tone, string> = {
  info: 'border-neutral-200 bg-neutral-50 text-neutral-700',
  warn: 'border-amber-200 bg-amber-50 text-amber-900',
  error: 'border-red-200 bg-red-50 text-red-900',
  ok: 'border-emerald-200 bg-emerald-50 text-emerald-900',
};

/**
 * 提示条。
 *
 * 刻意做成显眼的一块而不是小字角标：这套应用里最需要用户看清的
 * 恰恰是「哪些结论是估算」「哪些是离线示例」。
 */
export function Callout({ tone = 'info', title, children }: { tone?: Tone; title?: ReactNode; children?: ReactNode }) {
  return (
    <div className={`rounded-md border px-3 py-2 text-xs leading-relaxed ${TONE[tone]}`}>
      {title ? <div className="mb-0.5 font-semibold">{title}</div> : null}
      {children}
    </div>
  );
}
