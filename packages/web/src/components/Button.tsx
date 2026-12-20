import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md';

/**
 * 按钮。
 *
 * 规则：主按钮（primary）在同一屏里只出现一次——它表示「这一步唯一该做的事」。
 * 其余操作一律 secondary / ghost，破坏性操作才用 danger。
 */
const VARIANT: Record<Variant, string> = {
  primary:
    'border-accent bg-accent text-surface shadow-card hover:border-accent-strong hover:bg-accent-strong',
  secondary: 'border-line-strong bg-surface text-ink hover:bg-surface-2',
  ghost: 'border-transparent bg-transparent text-muted hover:bg-surface-2 hover:text-ink',
  danger: 'border-line-strong bg-surface text-danger hover:border-danger/40 hover:bg-danger-soft',
};

const SIZE: Record<Size, string> = {
  sm: 'h-8 px-2.5 text-[11px]',
  md: 'h-9 px-3.5 text-[12px]',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, children, className = '', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] border font-semibold transition-[color,background-color,border-color,box-shadow,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/25 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-55 disabled:active:scale-100 ${VARIANT[variant]} ${SIZE[size]} ${className}`}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
});
