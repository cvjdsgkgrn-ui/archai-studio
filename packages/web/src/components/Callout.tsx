import type { ReactNode } from 'react';

type Tone = 'info' | 'warn' | 'error' | 'ok';

const TONE: Record<Tone, string> = {
  info: 'border-[#bfdbfe] bg-[#eff6ff] text-[#1e40af]',
  warn: 'border-[#fde68a] bg-warning-soft text-[#92400e]',
  error: 'border-[#fecaca] bg-danger-soft text-[#991b1b]',
  ok: 'border-[#bbf7d0] bg-success-soft text-[#166534]',
};

/**
 * 提示条。
 *
 * 刻意做成显眼的一块而不是小字角标：这套应用里最需要用户看清的
 * 恰恰是「哪些结论是估算」「哪些是离线示例」。
 */
export function Callout({ tone = 'info', title, children }: { tone?: Tone; title?: ReactNode; children?: ReactNode }) {
  return (
    <div className={`rounded-[9px] border px-3 py-2.5 text-[11.5px] leading-relaxed ${TONE[tone]}`}>
      {title ? <div className="mb-0.5 text-[11.5px] font-semibold">{title}</div> : null}
      {children}
    </div>
  );
}
