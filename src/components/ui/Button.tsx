import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';

export type ButtonVariant = 'primary' | 'outline' | 'dark' | 'quiet';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-pen text-on-pen hover:bg-pen/90',
  outline: 'border-[1.5px] border-ink/30 bg-paper text-ink hover:border-ink',
  dark: 'bg-block text-on-block ring-1 ring-inset ring-on-block/15 hover:bg-block/90',
  quiet: 'text-link hover:bg-pen-soft',
};
// Eng kichigi ham 44px: barmoq bilan bosishga yetadi
const SIZES: Record<ButtonSize, string> = {
  sm: 'min-h-11 min-w-11 px-4 text-base',
  md: 'min-h-13 px-6 text-[17px]',
  lg: 'min-h-15 px-8 text-lg',
};

/** Tugma ko'rinishi. `<label>` kabi boshqa elementga ham shu ko'rinish kerak bo'lsa ishlatiladi. */
export function buttonClass(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', className?: string) {
  return cn('inline-flex items-center justify-center gap-2.5 rounded-btn py-1.5 text-center font-bold leading-tight transition-colors disabled:opacity-50', VARIANTS[variant], SIZES[size], className);
}

interface Common { variant?: ButtonVariant; size?: ButtonSize; className?: string; children: ReactNode }
type AsButton = Common & { loading?: boolean; to?: undefined; href?: undefined } & ButtonHTMLAttributes<HTMLButtonElement>;
type AsLink = Common & Omit<LinkProps, 'className' | 'children'> & { href?: undefined };
type AsAnchor = Common & { href: string; to?: undefined } & AnchorHTMLAttributes<HTMLAnchorElement>;

/** Bitta ekranda bitta `primary`. `to` berilsa ichki havola, `href` berilsa tashqi havola bo'ladi. */
export function Button(props: AsButton | AsLink | AsAnchor) {
  const { variant, size, className, children, ...rest } = props;
  const cls = buttonClass(variant, size, className);
  if ('to' in rest && rest.to !== undefined) return <Link {...(rest as LinkProps)} className={cls}>{children}</Link>;
  if ('href' in rest && rest.href !== undefined) return <a {...(rest as AnchorHTMLAttributes<HTMLAnchorElement>)} className={cls}>{children}</a>;
  const { loading, disabled, ...button } = rest as Omit<AsButton, keyof Common>;
  return (
    <button type="button" {...button} disabled={disabled || loading} aria-busy={loading || undefined} className={cls}>
      {loading && <Loader2 className="size-5 shrink-0 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}
