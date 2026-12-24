'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../lib/cn';

/**
 * Transient confirmation that something happened.
 *
 * The product had none. Every result — saved, deleted, invited, published — was an inline banner
 * rendered somewhere in the form that caused it, which has two failure modes: on a long form the
 * banner appears above the fold and the person who just pressed Save at the bottom never sees it,
 * and after a `router.refresh()` the component often remounts and the banner is simply gone.
 *
 * **Deliberately not for errors that need a decision.** A toast disappears; anything the user
 * must act on stays inline where the action is (`<Field error>`, the form's own alert). This is
 * for "that worked" and for failures where the only response is to try again later.
 *
 * ### Announcement
 *
 * The container is a single persistent `aria-live` region rather than one per toast. A live
 * region added to the DOM at the same moment as its content is unreliable — several screen
 * readers only watch regions that existed beforehand — which is the usual reason a hand-rolled
 * toast is silent for exactly the users who most need it.
 *
 * `polite` for success, `assertive` for errors, in two separate regions: a single region cannot
 * change politeness per message, and an error announced politely can wait behind a queue of
 * nothing-in-particular.
 */
export type ToastTone = 'success' | 'error' | 'info';

export interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
  /** An optional single action, e.g. Undo. Dismisses the toast when pressed. */
  action?: { label: string; onClick: () => void };
}

interface ToastContextValue {
  show: (message: string, options?: { tone?: ToastTone; action?: Toast['action'] }) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

/** How long a toast stays. Errors linger — they are more likely to be worth reading twice. */
const DURATION: Record<ToastTone, number> = { success: 4_000, info: 5_000, error: 8_000 };

export function ToastProvider({
  children,
  dismissLabel = 'Dismiss',
}: {
  children: React.ReactNode;
  dismissLabel?: string;
}) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const show = useCallback<ToastContextValue['show']>(
    (message, options) => {
      const tone = options?.tone ?? 'success';
      const id = nextId.current++;
      setToasts((current) => [...current, { id, message, tone, action: options?.action }]);
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), DURATION[tone]),
      );
    },
    [dismiss],
  );

  // Nothing should outlive the provider — a timer firing into an unmounted tree is a warning at
  // best and a leak at worst.
  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach(clearTimeout);
      pending.clear();
    };
  }, []);

  const value = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}

      {/*
        Both regions are always mounted, even with nothing in them — see the note above on why a
        live region created alongside its content goes unannounced.

        The assertive one used to also carry `role="alert"`, and that was the bug. An *empty*
        `role="alert"` then sat in the document on every page for as long as the app was open, so
        anything asking the page for "the alert" found this instead of the real message. Not
        hypothetical: four e2e specs across three files were failing on main because of it, half of
        them on `expect(pageAlert(page)).toHaveCount(0)`, which an always-present shell can never
        satisfy. `aria-live="assertive"` announces identically without claiming to *be* a message.

        The polite one keeps `role="status"` on purpose, and the asymmetry is the point. `status` is
        not a name anything queries to mean "the page's error", so an empty one costs nothing — and
        it earns its place, because it is the only accessible role a success toast has and three
        specs legitimately find their confirmation through it. Dropping it for symmetry broke all
        three, which is how this comment came to be this long.

        `aria-atomic="false"` on both, overriding the `true` that `role="status"` implies: atomic
        re-reads the whole region on every change, so someone who saves twice hears the first
        confirmation again underneath the second.

        And they are real flex boxes rather than `display: contents`. An element that generates no
        box is a documented hazard for accessibility-tree exposure, and a live region that is not in
        the tree announces nothing — a silent WCAG 4.1.3 failure with no visible symptom. The
        nesting costs one `gap` of invisible height inside a `pointer-events-none` overlay.
      */}
      <div
        // `pointer-events-none` on the stack, re-enabled per toast: an empty toast area must not
        // sit invisibly over the page swallowing clicks in the bottom-right corner.
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 sm:items-end"
      >
        <div
          role="status"
          aria-live="polite"
          aria-atomic="false"
          className="flex flex-col items-center gap-2 sm:items-end"
        >
          {toasts
            .filter((toast) => toast.tone !== 'error')
            .map((toast) => (
              <ToastCard key={toast.id} toast={toast} onDismiss={dismiss} dismissLabel={dismissLabel} />
            ))}
        </div>
        <div
          aria-live="assertive"
          aria-atomic="false"
          className="flex flex-col items-center gap-2 sm:items-end"
        >
          {toasts
            .filter((toast) => toast.tone === 'error')
            .map((toast) => (
              <ToastCard key={toast.id} toast={toast} onDismiss={dismiss} dismissLabel={dismissLabel} />
            ))}
        </div>
      </div>
    </ToastContext.Provider>
  );
}

/**
 * Show a toast.
 *
 * Throws when there is no provider rather than silently doing nothing: a confirmation that never
 * appears is a bug that survives review precisely because nothing complains about it.
 */
export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used inside a <ToastProvider>. Add it to the app shell.');
  }
  return context;
}

const TONE_STYLES: Record<ToastTone, string> = {
  success: 'border-success/40 bg-surface',
  error: 'border-danger/40 bg-surface',
  info: 'border-border bg-surface',
};

function ToastCard({
  toast,
  onDismiss,
  dismissLabel,
}: {
  toast: Toast;
  onDismiss: (id: number) => void;
  dismissLabel: string;
}) {
  return (
    <div
      className={cn(
        'pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border px-4 py-3 shadow-lg',
        TONE_STYLES[toast.tone],
      )}
    >
      {/*
        A coloured bar rather than a coloured message. The text stays on the foreground token so
        it keeps its contrast in both themes, and the tone is carried by a shape beside it —
        colour is never the only channel (WCAG 1.4.1), and the word in the message is the real one.
      */}
      <span
        aria-hidden="true"
        className={cn(
          'mt-0.5 h-4 w-1 shrink-0 rounded-full',
          toast.tone === 'success' && 'bg-success',
          toast.tone === 'error' && 'bg-danger',
          toast.tone === 'info' && 'bg-brand',
        )}
      />

      <p className="min-w-0 flex-1 text-sm text-fg">{toast.message}</p>

      {toast.action ? (
        <button
          type="button"
          onClick={() => {
            toast.action?.onClick();
            onDismiss(toast.id);
          }}
          className="shrink-0 rounded text-sm font-medium text-brand hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {toast.action.label}
        </button>
      ) : null}

      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label={dismissLabel}
        className="shrink-0 rounded text-fg-muted hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <svg
          width="14"
          height="14"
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
      </button>
    </div>
  );
}
