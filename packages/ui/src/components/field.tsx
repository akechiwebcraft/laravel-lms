'use client';

import { cloneElement, forwardRef, isValidElement, useId } from 'react';
import type { ReactElement } from 'react';
import { cn } from '../lib/cn';
import { CONTROL_BASE, controlClass, type ControlSize } from '../lib/control-class';

/**
 * A labelled form control, with its hint and its error wired to it.
 *
 * The product had 120 `onSubmit` handlers and **nine** `aria-invalid`/`aria-describedby`
 * attributes between them. Validation was server-side only and surfaced as a single banner at
 * the top of the form, so a screen-reader user was told "something is wrong" with no way to
 * find out which field, and a sighted user on a long form had to guess. That is WCAG 3.3.1
 * (Error Identification) failing on essentially every form in the application.
 *
 * The fix is structural rather than a sweep: this component *owns* the id, so wiring `htmlFor`,
 * `aria-describedby` and `aria-invalid` is not something a caller can forget. The same reasoning
 * as `EmptyState.action` being a required prop — make the correct thing the only thing.
 *
 * The control is passed as a child and cloned rather than configured by props, so `<Field>`
 * works with a native `<input>`, a `<select>`, a `<textarea>` or anything custom, without
 * growing a prop per control type.
 */
export interface FieldProps {
  label: string;
  /** Static guidance, always shown. Not the error. */
  hint?: string;
  /** When present the field is marked invalid and this is announced. */
  error?: string | null;
  required?: boolean;
  /** Visually hides the label while leaving it available to assistive tech. */
  labelHidden?: boolean;
  className?: string;
  children: ReactElement<Record<string, unknown>>;
}

export function Field({
  label,
  hint,
  error,
  required = false,
  labelHidden = false,
  className,
  children,
}: FieldProps) {
  const generatedId = useId();
  const childProps: Record<string, unknown> = isValidElement(children) ? children.props : {};
  // A caller who set an explicit id keeps it — some controls are targeted by other markup.
  const id = typeof childProps.id === 'string' ? childProps.id : generatedId;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;

  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={id} className={cn('block text-sm font-medium text-fg', labelHidden && 'sr-only')}>
        {label}
        {/*
          The asterisk is decorative — `required` on the control is what actually carries the
          fact to assistive tech, and an asterisk read aloud as "star" tells nobody anything.
        */}
        {required ? (
          <span aria-hidden="true" className="ms-0.5 text-danger-text">
            *
          </span>
        ) : null}
      </label>

      {cloneElement(children, {
        id,
        required: required || undefined,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': describedBy,
      })}

      {hint ? (
        <p id={hintId} className="text-xs text-fg-muted">
          {hint}
        </p>
      ) : null}

      {/*
        `role="alert"` so a validation failure that appears after submit is announced without
        the user having to go looking for it. Rendered after the control, and referenced by
        `aria-describedby`, so it is also reachable by navigating the field itself.
      */}
      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-danger-text">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The control class every form in the product had been copy-pasting.
 *
 * It appeared as a ~180-character Tailwind string inline in dozens of files, which is how the
 * focus ring and the border colour drifted between screens. `aria-invalid` drives the error
 * border here rather than a prop, so the visual state cannot disagree with the announced one.
 */
export const Input = forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> & { size?: ControlSize }
>(function Input({ className, size = 'md', ...props }, ref) {
  return <input ref={ref} className={controlClass(size, className)} {...props} />;
});

export const Select = forwardRef<
  HTMLSelectElement,
  Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'size'> & { size?: ControlSize }
>(function Select({ className, size = 'md', children, ...props }, ref) {
  return (
    <select ref={ref} className={controlClass(size, className)} {...props}>
      {children}
    </select>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, rows = 4, ...props }, ref) {
    return <textarea ref={ref} rows={rows} className={cn(CONTROL_BASE, 'py-2', className)} {...props} />;
  },
);
