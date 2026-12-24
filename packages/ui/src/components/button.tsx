import { forwardRef } from 'react';
import { cn } from '../lib/cn';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'link';
type Size = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** Shows a spinner and blocks interaction. Width is preserved to avoid layout shift. */
  loading?: boolean;
  /**
   * Required when the button has no visible text (icon buttons). A control a screen
   * reader announces as "button" and nothing else is not usable.
   */
  'aria-label'?: string;
}

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand text-fg-inverse hover:bg-brand-600 active:bg-brand-600',
  secondary: 'bg-surface-muted text-fg border border-border hover:bg-surface',
  ghost: 'text-fg hover:bg-surface-muted',
  danger: 'bg-danger text-fg-inverse hover:opacity-90',
  link: 'text-brand underline-offset-4 hover:underline p-0 h-auto',
};

const SIZES: Record<Size, string> = {
  // 44px minimum touch target on md and up (docs/07-UIUX.md §8).
  sm: 'h-9 px-3 text-[13px] gap-1.5',
  md: 'h-11 px-4 text-sm gap-2',
  lg: 'h-12 px-6 text-base gap-2',
  icon: 'h-11 w-11 p-0',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'primary', size = 'md', loading = false, disabled, children, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      // `disabled` alone removes the button from the tab order, so a user who tabbed
      // to it loses focus the moment it starts loading. aria-busy communicates the
      // state without stealing focus.
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center justify-center whitespace-nowrap rounded font-medium',
        'transition-colors duration-150',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
        'disabled:pointer-events-none disabled:opacity-50',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
        />
      )}
      {children}
    </button>
  );
});
