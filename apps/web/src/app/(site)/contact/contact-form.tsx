'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { publicLeadSchema, type Utm } from '@akechi/contracts';
import { Button, Field, Input, Textarea } from '@akechi/ui';

type Status = { kind: 'idle' | 'sending' | 'sent' } | { kind: 'failed'; message: string };

/** `FormData.get()` answers `string | File | null` — every field here is text, never a file input. */
function fieldValue(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value : '';
}

/**
 * The enquiry form.
 *
 * Validated against `publicLeadSchema` — the same schema the API parses — so the browser and the
 * server agree on what a valid enquiry is without a second copy of the rules (CLAUDE.md rule 11).
 * The client check exists to answer immediately, not to be trusted: the BFF parses the identical
 * schema again on arrival.
 *
 * The UTM parameters are passed in from the page's search params rather than read here, because a
 * client component that read `useSearchParams` would opt the whole route into client-side
 * rendering for a value the server already had.
 */
export function ContactForm({ utm }: { utm: Utm }) {
  const t = useTranslations('marketing.contact');
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const successRef = useRef<HTMLParagraphElement>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);

    const candidate = {
      name: fieldValue(data.get('name')),
      // Empty strings, not nulls, would fail `.email()` on a field the contract allows to be
      // absent — the two are different states and the schema distinguishes them.
      email: fieldValue(data.get('email')).trim() || null,
      phone: fieldValue(data.get('phone')).trim() || null,
      message: fieldValue(data.get('message')).trim() || null,
      ...utm,
    };

    const parsed = publicLeadSchema.safeParse(candidate);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? 'form');
        next[field] ??= issue.message;
      }
      setErrors(next);
      setStatus({ kind: 'idle' });
      return;
    }

    setErrors({});
    setStatus({ kind: 'sending' });

    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });

      if (res.ok) {
        setStatus({ kind: 'sent' });
        // Moving focus is what makes the acknowledgement reach someone who cannot see the form
        // disappear. Without it the form vanishes and focus lands on <body>.
        requestAnimationFrame(() => successRef.current?.focus());
        return;
      }

      setStatus({
        kind: 'failed',
        message: res.status === 429 ? t('errors.tooMany') : t('errors.failed'),
      });
    } catch {
      setStatus({ kind: 'failed', message: t('errors.offline') });
    }
  }

  if (status.kind === 'sent') {
    return (
      <div className="rounded-lg border border-border bg-surface p-6">
        <p
          ref={successRef}
          tabIndex={-1}
          role="status"
          className="text-base font-medium text-fg focus-visible:outline-none"
        >
          {t('sent.title')}
        </p>
        <p className="mt-2 text-sm leading-relaxed text-fg-muted">{t('sent.body')}</p>
      </div>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        // `submit` is async (it awaits `fetch`); React's `onSubmit` wants a void return, not a
        // Promise it would otherwise silently drop the rejection of.
        void submit(event);
      }}
      noValidate
      className="space-y-5 rounded-lg border border-border bg-surface p-6"
    >
      <Field label={t('fields.name')} required error={errors.name}>
        <Input name="name" autoComplete="name" />
      </Field>

      <Field label={t('fields.email')} hint={t('fields.contactHint')} error={errors.email}>
        <Input name="email" type="email" autoComplete="email" inputMode="email" />
      </Field>

      <Field label={t('fields.phone')} error={errors.phone}>
        <Input name="phone" type="tel" autoComplete="tel" inputMode="tel" />
      </Field>

      <Field label={t('fields.message')} hint={t('fields.messageHint')} error={errors.message}>
        <Textarea name="message" rows={5} />
      </Field>

      {status.kind === 'failed' && (
        <p role="alert" className="text-sm font-medium text-danger-text">
          {status.message}
        </p>
      )}

      <Button type="submit" loading={status.kind === 'sending'}>
        {t('submit')}
      </Button>

      <p className="text-xs leading-relaxed text-fg-muted">{t('privacy')}</p>
    </form>
  );
}
