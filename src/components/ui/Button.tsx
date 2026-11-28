import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'success' | 'ghost' | 'danger' | 'whatsapp';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-berry-500 text-white shadow-soft hover:bg-berry-600 active:bg-berry-700',
  secondary: 'bg-white text-ink ring-1 ring-cream-300 shadow-soft hover:bg-cream-50 hover:ring-gold-400',
  success: 'bg-leaf-600 text-white shadow-soft hover:bg-leaf-700',
  ghost: 'text-ink-soft hover:bg-cream-200 hover:text-ink',
  danger: 'bg-white text-berry-700 ring-1 ring-berry-200 hover:bg-berry-50',
  whatsapp: 'bg-[#1f7a4d] text-white shadow-soft hover:bg-[#186540]',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-9 px-3 text-sm gap-1.5 rounded-xl',
  md: 'h-11 px-4 text-[15px] gap-2 rounded-2xl',
  lg: 'h-14 px-6 text-lg gap-2.5 rounded-2xl',
};

export function buttonClasses(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', extra = ''): string {
  return [
    'inline-flex select-none items-center justify-center font-bold transition-colors duration-150',
    'disabled:cursor-not-allowed disabled:opacity-55',
    VARIANTS[variant],
    SIZES[size],
    extra,
  ].join(' ');
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading = false, icon, className = '', children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={buttonClasses(variant, size, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <LoaderCircle className="size-[1.15em] animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});
