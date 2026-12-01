import type { ReactNode, TextareaHTMLAttributes, InputHTMLAttributes } from 'react';

export function Label({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <label className="mb-1 flex items-baseline gap-2 text-xs font-medium text-neutral-600">
      <span>{children}</span>
      {hint ? <span className="font-normal text-neutral-400">{hint}</span> : null}
    </label>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  const { className = '', ...rest } = props;
  return (
    <input
      className={`w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-neutral-900 disabled:bg-neutral-50 ${className}`}
      {...rest}
    />
  );
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const { className = '', ...rest } = props;
  return (
    <textarea
      className={`w-full resize-y rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm leading-relaxed outline-none focus:border-neutral-900 ${className}`}
      {...rest}
    />
  );
}

export function Select(props: InputHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[] }) {
  const { options, className = '', ...rest } = props;
  return (
    <select
      className={`w-full rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-neutral-900 ${className}`}
      {...rest}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
