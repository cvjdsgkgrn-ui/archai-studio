import type { ReactNode } from 'react';

type Tone = 'info' | 'warn' | 'error' | 'ok';

const TONE: Record<Tone, string> = {
  // 四种提示色统一走纸面暖色系：边框比底色深一档，文字用同色系的深调。
  // 原来是蓝/黄/红/绿的饱和色，在米黄纸面上会跳出来，像贴了张便利贴。
  info: 'border-line-strong bg-surface-2 text-ink',
  warn: 'border-[#d9c9a3] bg-warning-soft text-warning',
  error: 'border-[#d9b8b2] bg-danger-soft text-danger',
  ok: 'border-[#c2cfbe] bg-success-soft text-success',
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
