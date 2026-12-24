'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { Route } from 'next';
import { useTranslations } from 'next-intl';
import type { QuestionBank } from '@akechi/contracts';
import { Button, Can, ConfirmDialog, Dialog, EmptyState, Field, Input, Textarea, useToast } from '@akechi/ui';
import { Icon } from '../../../../components/ui/icon';
import { useFormErrors } from '../../../../lib/use-form-errors';
import { useRefresh } from '../../../../lib/use-refresh';

/**
 * Question banks list + create/rename/delete.
 *
 * The list is server-rendered and passed in as `initial`; after any write we `refresh()`
 * so the server re-fetches and this re-renders from fresh props — no client cache to drift.
 * Every mutating control sits behind `<Can>` (UX only; the API guard is the boundary).
 */
export function BanksClient({ initial }: { initial: QuestionBank[] }) {
  const t = useTranslations('questionBanks');
  const { refresh } = useRefresh();
  const toast = useToast();
  const [editing, setEditing] = useState<QuestionBank | null>(null);
  const [open, setOpen] = useState(false);

  return (
    <section aria-labelledby="banks-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="banks-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        </div>
        <Can permission="assess.question.create">
          <Button
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <Icon name="Plus" size={16} />
            {t('create')}
          </Button>
        </Can>
      </header>

      {initial.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          // The CTA opens the same dialog the header button does — an empty state that only
          // describes the emptiness is the thing the design system refuses to render.
          action={{
            label: t('create'),
            onClick: () => {
              setEditing(null);
              setOpen(true);
            },
          }}
        />
      ) : (
        <ul className="space-y-3">
          {initial.map((bank) => (
            <li key={bank.id} className="rounded-lg border border-border bg-surface">
              <div className="flex items-start gap-3 p-4">
                <Icon name="ClipboardCheck" size={18} className="mt-0.5 shrink-0 text-fg-muted" aria-hidden />
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold text-fg">
                    <Link
                      href={`/admin/question-banks/${bank.id}` as Route}
                      className="rounded hover:text-brand hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                    >
                      {bank.name}
                    </Link>
                  </h2>
                  {bank.description ? <p className="mt-1 text-sm text-fg-muted">{bank.description}</p> : null}
                  <p className="mt-2 text-xs text-fg-muted">
                    {t('questionCount', { count: bank.questionCount })}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Can permission="assess.question.update">
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`${t('form.editTitle')}: ${bank.name}`}
                      onClick={() => {
                        setEditing(bank);
                        setOpen(true);
                      }}
                    >
                      <Icon name="FileEdit" size={16} />
                    </Button>
                  </Can>
                  <Can permission="assess.question.delete">
                    <DeleteBank bank={bank} onDone={() => refresh()} />
                  </Can>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {open ? (
        <BankDialog
          bank={editing}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            /*
              A toast rather than an inline banner. The dialog that would have held one is
              closing, and `refresh()` re-renders this list from the server — so a
              confirmation rendered anywhere inside either would be unmounted before it was
              read. That is the failure mode the toast layer exists for: it lives in the shell,
              above everything that remounts.
            */
            toast.show(t('saved'));
            refresh();
          }}
        />
      ) : null}
      {/*
        A permanently-mounted `aria-live` region reading "Loading…" used to sit here. It was
        never conditional, so it announced nothing useful and, worse, occupied the polite queue
        with a word that was not true. The shell's toast layer is the real live region now.
      */}
    </section>
  );
}

function DeleteBank({ bank, onDone }: { bank: QuestionBank; onDone: () => void }) {
  const t = useTranslations('questionBanks');
  const tc = useTranslations('common');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function remove() {
    setBusy(true);
    try {
      const res = await fetch(`/api/assess/question-banks/${bank.id}`, { method: 'DELETE' });
      if (res.ok) {
        setConfirming(false);
        onDone();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        aria-label={`${t('delete.action')}: ${bank.name}`}
        onClick={() => setConfirming(true)}
      >
        <Icon name="Trash2" size={16} />
      </Button>

      {/*
        Was a `window.confirm`. Deleting a bank takes every question in it, so this is among the
        most destructive actions in the product — and it was gated by a dialog that cannot be
        translated, cannot name the bank in styled text, and is suppressed outright by some
        mobile browsers, which quietly turned "confirm before deleting" into "delete".

        `tone="danger"` colours the button; the wording still states the consequence, because
        colour is not a channel every reader receives.
      */}
      <ConfirmDialog
        open={confirming}
        onCancel={() => setConfirming(false)}
        onConfirm={() => void remove()}
        title={`${t('delete.action')}: ${bank.name}`}
        description={t('delete.confirm', { count: bank.questionCount })}
        confirmLabel={t('delete.action')}
        cancelLabel={tc('cancel')}
        tone="danger"
        loading={busy}
      />
    </>
  );
}

function BankDialog({
  bank,
  onClose,
  onSaved,
}: {
  bank: QuestionBank | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('questionBanks');
  const tc = useTranslations('common');
  const isEdit = bank !== null;
  const [name, setName] = useState(bank?.name ?? '');
  const [description, setDescription] = useState(bank?.description ?? '');
  const [busy, setBusy] = useState(false);
  const { message: error, fieldError, capture, fail, reset } = useFormErrors();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    reset();
    try {
      const res = await fetch(
        isEdit ? `/api/assess/question-banks/${bank.id}` : '/api/assess/question-banks',
        {
          method: isEdit ? 'PATCH' : 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name, description: description || null }),
        },
      );
      if (!res.ok) {
        // Capture rather than throw: the response names the field, and a thrown string can only
        // carry the sentence. The catch below now only sees transport failures.
        await capture(res);
        return;
      }
      onSaved();
    } catch {
      fail(tc('error'));
    } finally {
      setBusy(false);
    }
  }

  /*
   * Per-field validation, shown only once the field has been touched.
   *
   * Validating on every keystroke from empty means the first character typed is greeted with
   * "too short", which is scolding someone for not having finished. `touched` defers it to the
   * point where the message is information rather than noise.
   *
   * `<Field error>` is what carries this to assistive tech — it sets `aria-invalid` on the
   * control and wires `aria-describedby` to the message. Across the product there were nine
   * such attributes for 120 forms, so a screen-reader user was told "something is wrong" with
   * no way to learn which field. That is WCAG 3.3.1, and this is what fixing it looks like at
   * one call site.
   */
  const [touched, setTouched] = useState(false);
  const nameError = touched && name.trim().length < 2 ? t('form.nameTooShort') : null;

  return (
    <Dialog
      open
      onClose={onClose}
      title={isEdit ? t('form.editTitle') : t('form.createTitle')}
      closeLabel={tc('close')}
      size="sm"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {tc('cancel')}
          </Button>
          {/* `form` attribute rather than nesting the buttons inside the <form>, because the
              footer is a sibling of the body inside <Dialog>. */}
          <Button type="submit" form="bank-form" loading={busy} disabled={name.trim().length < 2}>
            {tc('save')}
          </Button>
        </>
      }
    >
      {error ? (
        <p role="alert" className="mb-3 text-sm text-danger-text">
          {error}
        </p>
      ) : null}

      <form id="bank-form" onSubmit={(e) => void submit(e)} className="space-y-4">
        <Field label={t('form.name')} required error={nameError ?? fieldError('name')}>
          <Input
            value={name}
            minLength={2}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => setTouched(true)}
          />
        </Field>

        <Field
          label={t('form.description')}
          hint={t('form.descriptionHint')}
          error={fieldError('description')}
        >
          <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}
