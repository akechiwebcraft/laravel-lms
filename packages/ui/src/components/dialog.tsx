'use client';

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { cn } from '../lib/cn';
import { FOCUSABLE_SELECTOR, nextFocus } from '../lib/focus-trap';
import { Button } from './button';
import { Field, Input, Textarea } from './field';

/**
 * The modal dialog, once, for everybody.
 *
 * Eleven surfaces in `apps/web` hand-rolled `role="dialog"` before this existed, each getting a
 * slightly different subset of the contract right: some trapped Tab, most did not; some closed
 * on Escape; none restored focus to the control that opened them, so a keyboard user who closed
 * a dialog was dropped at the top of the document and had to tab all the way back.
 *
 * `aria-modal="true"` is a promise that the rest of the page is inert. The trap is what makes
 * that promise true rather than a decoration — see `lib/focus-trap.ts` for the rules and their
 * tests.
 *
 * Body scroll is locked while open. Without it the page behind scrolls under the overlay on a
 * touch device, which on a phone is indistinguishable from the dialog itself having moved.
 */
export interface DialogProps {
  open: boolean;
  onClose: () => void;
  /** Names the dialog for assistive tech and renders as its heading. Required — an unnamed dialog is announced as "dialog" and nothing else. */
  title: string;
  description?: string;
  children?: React.ReactNode;
  /** Rendered right-aligned at the foot. Omit for a dialog whose only exit is Close. */
  footer?: React.ReactNode;
  /** Wider variant for content that needs it (a table, a diff). */
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  /** Label for the always-present close button. */
  closeLabel?: string;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  className,
  closeLabel = 'Close',
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  /** Whatever had focus when the dialog opened, so it can be handed back on close. */
  const returnTo = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  const close = useCallback(() => {
    onClose();
    // Queued, not immediate: React has not unmounted the panel yet, and focusing the trigger
    // while a descendant still holds focus lets the browser move it straight back.
    const target = returnTo.current;
    if (target) queueMicrotask(() => target.focus());
  }, [onClose]);

  useEffect(() => {
    if (!open) return;

    returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== 'Tab') return;

      const focusable = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []);
      const active = document.activeElement;
      const target = nextFocus({
        focusable,
        active: focusable.find((el) => el === active) ?? null,
        shiftKey: e.shiftKey,
      });
      // null means "the browser's own Tab is correct here" — the overwhelmingly common case.
      if (target) {
        e.preventDefault();
        target.focus();
      }
    };

    document.addEventListener('keydown', onKey);

    // Move focus in. The panel itself, not its first control: landing on a destructive button
    // is how someone confirms a deletion by reflex, and landing mid-form skips the heading that
    // says what the form is for.
    panelRef.current?.focus();

    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [open, close]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6">
      {/*
        A button, not a div with onClick: clicking the backdrop is a real action, and a div that
        does something is invisible to a keyboard. It is aria-hidden because the dialog already
        has a close button — announcing a second, identical exit is noise.
      */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className="absolute inset-0 bg-black/50"
        onClick={close}
      />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={cn(
          'relative flex max-h-[90dvh] w-full flex-col rounded-t-lg bg-surface shadow-xl sm:rounded-lg',
          'focus:outline-none',
          size === 'sm' && 'sm:max-w-sm',
          size === 'md' && 'sm:max-w-lg',
          size === 'lg' && 'sm:max-w-3xl',
          className,
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-fg">
              {title}
            </h2>
            {description ? (
              <p id={descriptionId} className="mt-1 text-sm text-fg-muted">
                {description}
              </p>
            ) : null}
          </div>
          <Button variant="ghost" size="sm" onClick={close} aria-label={closeLabel} className="shrink-0">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </Button>
        </div>

        {children ? <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div> : null}

        {footer ? (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * "Are you sure?", properly.
 *
 * Replaces `window.confirm`, which 27 call sites reached for — including deleting a question
 * bank and submitting an exam. The browser dialog cannot be styled, cannot be translated, cannot
 * show any context beyond one string, is announced with no relationship to the control that
 * triggered it, and on some mobile browsers is suppressed entirely, which turns "confirm before
 * deleting" into "delete".
 *
 * `tone="danger"` colours the confirm button and nothing else — the wording still has to say
 * what will happen, because colour is not a channel everyone receives (WCAG 1.4.1).
 */
export interface ConfirmDialogProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  title: string;
  /** What will happen, in words. Say the consequence, not "this action cannot be undone". */
  description?: string;
  confirmLabel: string;
  cancelLabel: string;
  tone?: 'default' | 'danger';
  /** Blocks the confirm button and shows a spinner while the action is in flight. */
  loading?: boolean;
  children?: React.ReactNode;
}

export function ConfirmDialog({
  open,
  onCancel,
  onConfirm,
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = 'default',
  loading = false,
  children,
}: ConfirmDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title={title}
      description={description}
      size="sm"
      closeLabel={cancelLabel}
      /*
        The two footer buttons carry test ids as well as their labels, and the labels are the reason.
        `confirmLabel` is deliberately the verb — "Delete" beats "Confirm", which is half the point of
        replacing `window.confirm` — so it is different at all twenty-two call sites. That makes it a
        good label for a person and a useless one for a shared test helper: keying on it means
        twenty-two lookups that drift, and keying on position instead ("the last button") breaks the
        first time a dialog's body contains a button of its own. One stable hook, no behaviour and no
        accessible name changed.
      */
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={loading} data-testid="confirm-cancel">
            {cancelLabel}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            loading={loading}
            onClick={onConfirm}
            data-testid="confirm-accept"
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}

/**
 * `await confirm({...})` — the shape `window.confirm` had, without the browser dialog.
 *
 * `ConfirmDialog` is the right primitive but the wrong ergonomics for a mechanical migration:
 * every `if (!window.confirm(msg)) return;` sat mid-function, and turning each one into rendered
 * state means hoisting the pending action into `useState`, splitting the handler in two and
 * re-threading whatever it had closed over. Twenty-two call sites of that is twenty-two chances
 * to change behaviour while claiming to change presentation.
 *
 * This keeps the call shape — one line in, one line out — so each migration is a substitution
 * that cannot alter control flow, and the dialog it opens is the accessible one.
 *
 * The promise resolves `false` on cancel, Escape, backdrop, and provider unmount. It never
 * rejects: a caller writing `if (!(await confirm(...))) return;` has no catch, and a rejection
 * there would escape as an unhandled rejection instead of declining the action.
 */
export interface ConfirmOptions {
  title: string;
  /** What will happen, in words. */
  description?: string;
  /** Defaults to the provider's label. Pass the verb — "Delete" beats "Confirm". */
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

/**
 * `await prompt({...})` — `window.prompt`, replaced.
 *
 * Three call sites reached for the browser prompt, and two of them collected the *reason* for an
 * irreversible action: revoking a certificate and refunding a payment. A browser prompt cannot
 * mark a field required, cannot validate, cannot say what is being refunded, cannot be
 * translated, and is suppressed outright in some mobile browsers — where it returns null and the
 * action silently does nothing, which reads to the user as a broken button.
 *
 * Resolves the trimmed string, or `null` if cancelled.
 */
export interface PromptOptions {
  title: string;
  description?: string;
  /** The field's visible label — not a placeholder. Placeholders vanish as soon as you type. */
  label: string;
  initialValue?: string;
  hint?: string;
  /** Trimmed length required before Confirm enables. Default 1: a blank reason is not a reason. */
  minLength?: number;
  /** For reasons and notes, where one line is not enough room to be honest. */
  multiline?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
}

type PromptFn = (options: PromptOptions) => Promise<string | null>;

const ConfirmContext = createContext<ConfirmFn | null>(null);
const PromptContext = createContext<PromptFn | null>(null);

/**
 * The plumbing both providers share: hold one pending resolver, settle it exactly once, and never
 * leave a caller awaiting a promise that cannot settle.
 */
function usePending<TOptions, TAnswer>(declined: TAnswer) {
  const [request, setRequest] = useState<TOptions | null>(null);
  const resolveRef = useRef<((answer: TAnswer) => void) | null>(null);

  const ask = useCallback(
    (options: TOptions) =>
      new Promise<TAnswer>((resolve) => {
        // A second question raised while one is open settles the first as declined. Dropping the
        // earlier resolver instead would leave its caller awaiting forever, holding whatever it
        // captured for the life of the page.
        resolveRef.current?.(declined);
        resolveRef.current = resolve;
        setRequest(options);
      }),
    [declined],
  );

  const settle = useCallback((answer: TAnswer) => {
    const resolve = resolveRef.current;
    resolveRef.current = null;
    setRequest(null);
    resolve?.(answer);
  }, []);

  // Same reasoning at the other end: if the provider goes away mid-question, decline rather than
  // strand the caller. Declining is the safe direction — the pending action is the destructive one.
  useEffect(() => () => resolveRef.current?.(declined), [declined]);

  return { request, ask, settle };
}

export function ConfirmProvider({
  children,
  labels,
}: {
  children: React.ReactNode;
  /** Fallback button copy, supplied once from the app's translations. */
  labels: { confirm: string; cancel: string };
}) {
  const confirmState = usePending<ConfirmOptions, boolean>(false);
  const promptState = usePending<PromptOptions, string | null>(null);

  return (
    <ConfirmContext.Provider value={confirmState.ask}>
      <PromptContext.Provider value={promptState.ask}>
        {children}

        <ConfirmDialog
          open={confirmState.request !== null}
          onCancel={() => confirmState.settle(false)}
          onConfirm={() => confirmState.settle(true)}
          title={confirmState.request?.title ?? ''}
          description={confirmState.request?.description}
          confirmLabel={confirmState.request?.confirmLabel ?? labels.confirm}
          cancelLabel={confirmState.request?.cancelLabel ?? labels.cancel}
          tone={confirmState.request?.tone}
        />

        {/*
          Keyed on the request so a fresh prompt starts from its own `initialValue` rather than
          whatever the last one was left holding.
        */}
        {promptState.request ? (
          <PromptDialog
            key={promptState.request.title + promptState.request.label}
            options={promptState.request}
            labels={labels}
            onSettle={promptState.settle}
          />
        ) : null}
      </PromptContext.Provider>
    </ConfirmContext.Provider>
  );
}

function PromptDialog({
  options,
  labels,
  onSettle,
}: {
  options: PromptOptions;
  labels: { confirm: string; cancel: string };
  onSettle: (answer: string | null) => void;
}) {
  const [value, setValue] = useState(options.initialValue ?? '');
  const minLength = options.minLength ?? 1;
  const tooShort = value.trim().length < minLength;
  const Control = options.multiline ? Textarea : Input;

  return (
    <Dialog
      open
      onClose={() => onSettle(null)}
      title={options.title}
      description={options.description}
      size="sm"
      closeLabel={options.cancelLabel ?? labels.cancel}
      footer={
        <>
          <Button variant="secondary" onClick={() => onSettle(null)} data-testid="prompt-cancel">
            {options.cancelLabel ?? labels.cancel}
          </Button>
          {/*
            `form` rather than nesting: the footer is a sibling of the body inside <Dialog>. This
            is what makes Enter submit, which is the one thing `window.prompt` did right.
          */}
          <Button
            type="submit"
            form="prompt-form"
            variant={options.tone === 'danger' ? 'danger' : 'primary'}
            disabled={tooShort}
            data-testid="prompt-submit"
          >
            {options.confirmLabel ?? labels.confirm}
          </Button>
        </>
      }
    >
      <form
        id="prompt-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!tooShort) onSettle(value.trim());
        }}
      >
        <Field label={options.label} hint={options.hint} required={minLength > 0}>
          <Control
            value={value}
            rows={options.multiline ? 3 : undefined}
            onChange={(e: React.ChangeEvent<HTMLInputElement & HTMLTextAreaElement>) =>
              setValue(e.target.value)
            }
          />
        </Field>
      </form>
    </Dialog>
  );
}

/**
 * Ask for confirmation, and await the answer.
 *
 * Throws without a provider. The alternative — resolving `true` so the action proceeds
 * unconfirmed — is precisely the bug this component exists to remove.
 */
export function useConfirm(): ConfirmFn {
  const context = useContext(ConfirmContext);
  if (!context) {
    throw new Error('useConfirm must be used inside a <ConfirmProvider>. Add it to the app shell.');
  }
  return context;
}

/** Ask for a string, and await it. Resolves `null` if cancelled. */
export function usePrompt(): PromptFn {
  const context = useContext(PromptContext);
  if (!context) {
    throw new Error('usePrompt must be used inside a <ConfirmProvider>. Add it to the app shell.');
  }
  return context;
}
