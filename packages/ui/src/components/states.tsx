import { cn } from '../lib/cn';
import { Button } from './button';

/**
 * The honest-state primitives.
 *
 * Every list and detail surface must render loading, empty and error states
 * (CLAUDE.md rule 14). They live here so "we'll add the empty state later" stops
 * being an option — the component makes the CTA a required prop.
 */

export interface EmptyStateProps {
  title: string;
  description?: string;
  /**
   * Required, not optional. An empty state without a next action tells the user they
   * have nothing and offers no way out of it; review rejects those.
   */
  action: { label: string; onClick?: () => void; href?: string };
  secondaryAction?: { label: string; onClick?: () => void; href?: string };
  icon?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  title,
  description,
  action,
  secondaryAction,
  icon,
  className,
}: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-14 text-center', className)}>
      {icon ? (
        <div aria-hidden="true" className="mb-4 text-fg-muted">
          {icon}
        </div>
      ) : null}
      <h3 className="text-base font-medium text-fg">{title}</h3>
      {description ? <p className="mt-1 max-w-sm text-sm text-fg-muted">{description}</p> : null}
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <ActionButton action={action} variant="primary" />
        {secondaryAction ? <ActionButton action={secondaryAction} variant="secondary" /> : null}
      </div>
    </div>
  );
}

function ActionButton({
  action,
  variant,
}: {
  action: NonNullable<EmptyStateProps['action']>;
  variant: 'primary' | 'secondary';
}) {
  if (action.href) {
    return (
      <a
        href={action.href}
        className={cn(
          'inline-flex h-11 items-center rounded px-4 text-sm font-medium',
          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
          variant === 'primary'
            ? 'bg-brand text-fg-inverse hover:bg-brand-600'
            : 'border border-border bg-surface-muted text-fg',
        )}
      >
        {action.label}
      </a>
    );
  }
  return (
    <Button variant={variant} onClick={action.onClick}>
      {action.label}
    </Button>
  );
}

export interface ErrorStateProps {
  title?: string;
  description?: string;
  /** Shown so a user can quote it to support and have it found in the logs. */
  requestId?: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({
  title = "We couldn't load this",
  description = 'This is on us, not you. Try again in a moment.',
  requestId,
  onRetry,
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn('flex flex-col items-center justify-center px-6 py-14 text-center', className)}
    >
      <h3 className="text-base font-medium text-fg">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-fg-muted">{description}</p>
      {onRetry ? (
        <Button variant="secondary" className="mt-5" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
      {requestId ? (
        <p className="mt-4 font-mono text-xs text-fg-muted">
          Reference: <span className="select-all">{requestId}</span>
        </p>
      ) : null}
    </div>
  );
}

export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn('animate-pulse rounded bg-surface-muted motion-reduce:animate-none', className)}
      {...props}
    />
  );
}

/**
 * The honest "not built yet" surface.
 *
 * Shipping a fake chart to fill a gap teaches users to distrust every chart. This
 * says plainly what is missing and when it is planned.
 */
export function ModuleStub({
  title,
  description,
  plannedPhase,
  className,
}: {
  title: string;
  description?: string;
  plannedPhase?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-lg border border-dashed border-border px-6 py-14 text-center',
        className,
      )}
    >
      <h3 className="text-base font-medium text-fg">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-fg-muted">
        {description ?? 'This module is specified but not built yet. Nothing here is simulated.'}
      </p>
      {plannedPhase ? (
        <span className="mt-4 rounded-sm bg-surface-muted px-2 py-1 text-xs text-fg-muted">
          Planned: {plannedPhase}
        </span>
      ) : null}
    </div>
  );
}
