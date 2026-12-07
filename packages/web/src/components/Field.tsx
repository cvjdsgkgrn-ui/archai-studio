import type { ReactNode, TextareaHTMLAttributes, InputHTMLAttributes } from 'react';

/**
 * 表单基础件。
 *
 * 标签在上、说明在标签右侧，错误由调用方放在字段下方：
 * 这套应用里字段很多，统一的纵向节奏比「一行塞两个控件」更容易扫读。
 */
export function Label({ children, hint, htmlFor }: { children: ReactNode; hint?: string; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1 flex items-baseline gap-2 text-[11px] font-medium text-muted">
      <span>{children}</span>
      {hint ? <span className="font-normal text-faint">{hint}</span> : null}
    </label>
  );
}

const INPUT_BASE =
  'w-full rounded-[8px] border border-line-strong bg-surface px-2.5 text-[13px] text-ink outline-none transition-colors placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/10 disabled:bg-surface-2 disabled:text-muted';

export function Input({ className = '', ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${INPUT_BASE} h-9 ${className}`} {...rest} />;
}

export function Textarea({ className = '', ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`${INPUT_BASE} resize-y py-2 leading-relaxed ${className}`} {...rest} />;
}

export function Select(props: InputHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[] }) {
  const { options, className = '', ...rest } = props;
  return (
    <select className={`${INPUT_BASE} h-9 ${className}`} {...rest}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
