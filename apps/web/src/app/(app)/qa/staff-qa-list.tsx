'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { Answer, QaInboxStatus, StaffQuestion } from '@akechi/contracts';
import { Button, EmptyState, useCan, useConfirm } from '@akechi/ui';
import { Icon } from '../../../components/ui/icon';
import { problemMessage } from '../../../lib/problem';
import { useRefresh } from '../../../lib/use-refresh';

/**
 * The staff Q&A inbox list (E9.5). Renders questions across the tenant (server-fetched, staff-only)
 * and lets a moderator answer, resolve, or delete each — reusing the very same E9.4 endpoints the
 * learner panel uses, which already allow staff via `learn.qa.moderate`. After any change we
 * `refresh()` so the list re-renders from server truth (a resolved question leaves the Open
 * filter, a new answer appears) rather than drifting on optimistic client state.
 */
export function StaffQaList({ questions, status }: { questions: StaffQuestion[]; status: QaInboxStatus }) {
  const t = useTranslations('qaInbox');
  const [error, setError] = useState<string | null>(null);

  return (
    <section aria-labelledby="qa-inbox-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6">
        <h1 id="qa-inbox-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle', { count: questions.length })}</p>

        <div
          role="group"
          aria-label={t('title')}
          className="mt-3 inline-flex rounded-md border border-border p-0.5 text-sm"
        >
          <FilterTab status="open" current={status} label={t('filterOpen')} />
          <FilterTab status="all" current={status} label={t('filterAll')} />
        </div>
      </header>

      {error ? (
        <p className="mb-3 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}

      {questions.length === 0 ? (
        <EmptyState
          title={t('empty')}
          description={status === 'open' ? t('emptyOpen') : t('emptyAll')}
          action={
            status === 'open'
              ? { label: t('viewAll'), href: '/qa?status=all' }
              : { label: t('backToDashboard'), href: '/dashboard' }
          }
        />
      ) : (
        <ul className="space-y-3">
          {questions.map((q) => (
            <StaffQaItem key={q.id} question={q} setError={setError} />
          ))}
        </ul>
      )}
    </section>
  );
}

function FilterTab({
  status,
  current,
  label,
}: {
  status: QaInboxStatus;
  current: QaInboxStatus;
  label: string;
}) {
  const active = status === current;
  return (
    <Link
      href={`/qa?status=${status}`}
      aria-current={active ? 'page' : undefined}
      className={
        active
          ? 'rounded px-3 py-1 font-medium text-fg bg-surface-muted'
          : 'rounded px-3 py-1 text-fg-muted hover:text-fg'
      }
    >
      {label}
    </Link>
  );
}

function StaffQaItem({
  question,
  setError,
}: {
  question: StaffQuestion;
  setError: (m: string | null) => void;
}) {
  const t = useTranslations('qaInbox');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const { can } = useCan();
  const { refresh, refreshing } = useRefresh();
  const canAnswer = can('learn.qa.answer');
  const [answerBody, setAnswerBody] = useState('');
  const [busy, setBusy] = useState(false);

  async function call(url: string, method: string, payload?: unknown): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method,
        headers: payload ? { 'content-type': 'application/json' } : undefined,
        body: payload ? JSON.stringify(payload) : undefined,
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      return true;
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function postAnswer(e: React.FormEvent) {
    e.preventDefault();
    if (!answerBody.trim()) return;
    if (
      await call(`/api/learn/learn/questions/${question.id}/answers`, 'POST', { body: answerBody.trim() })
    ) {
      setAnswerBody('');
      refresh();
    }
  }

  async function toggleResolved() {
    if (
      await call(`/api/learn/learn/questions/${question.id}/resolve`, 'POST', {
        resolved: !question.resolved,
      })
    ) {
      refresh();
    }
  }

  async function removeQuestion() {
    const ok = await confirm({
      title: t('removeQuestion'),
      description: t('removeQuestionConfirm'),
      confirmLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    if (await call(`/api/learn/learn/questions/${question.id}`, 'DELETE')) refresh();
  }

  async function removeAnswer(id: string) {
    const ok = await confirm({
      title: t('removeAnswer'),
      description: t('removeAnswerConfirm'),
      confirmLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    if (await call(`/api/learn/learn/answers/${id}`, 'DELETE')) refresh();
  }

  function who(byStaff: boolean, isMine: boolean): string {
    if (isMine) return t('you');
    return byStaff ? t('instructor') : t('learner');
  }

  return (
    <li className="rounded-lg border border-border bg-surface p-3 text-sm">
      <p className="text-xs font-medium text-fg-muted">
        {t('inCourse', { course: question.courseTitle, lesson: question.lessonTitle })}
      </p>

      <div className="mt-1 flex items-start gap-2">
        <Icon name="MessageSquare" size={15} className="mt-0.5 shrink-0 text-fg-muted" aria-hidden />
        <p className="flex-1 whitespace-pre-wrap break-words text-fg">{question.body}</p>
        {question.resolved ? (
          <span className="shrink-0 rounded bg-surface-muted px-1.5 py-0.5 text-caption font-medium text-fg">
            {t('resolvedBadge')}
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => void toggleResolved()}
          disabled={busy}
          aria-pressed={question.resolved}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-fg-muted hover:text-fg disabled:opacity-50"
          aria-label={question.resolved ? t('reopen') : t('markResolved')}
          title={question.resolved ? t('reopen') : t('markResolved')}
        >
          <Icon name="ClipboardCheck" size={14} />
        </button>
        <button
          type="button"
          onClick={() => void removeQuestion()}
          disabled={busy}
          aria-label={t('removeQuestion')}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-fg-muted hover:text-danger disabled:opacity-50"
        >
          <Icon name="Trash2" size={14} />
        </button>
      </div>

      {question.answers.length > 0 ? (
        <ul className="ms-6 mt-2 space-y-1.5 border-s border-border ps-3">
          {question.answers.map((a: Answer) => (
            <li key={a.id} className="flex items-start gap-2 text-xs">
              <div className="flex-1">
                <p className="whitespace-pre-wrap break-words text-fg">{a.body}</p>
                <span
                  className={a.byStaff ? 'text-caption font-medium text-brand' : 'text-caption text-fg-muted'}
                >
                  {who(a.byStaff, a.isMine)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void removeAnswer(a.id)}
                disabled={busy}
                aria-label={t('removeAnswer')}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-fg-muted hover:text-danger disabled:opacity-50"
              >
                <Icon name="Trash2" size={13} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="ms-6 mt-1.5 text-xs text-fg-muted">{t('answersCount', { count: 0 })}</p>
      )}

      {canAnswer ? (
        <form className="ms-6 mt-2 flex flex-col gap-1.5" onSubmit={(e) => void postAnswer(e)}>
          <label htmlFor={`inbox-answer-${question.id}`} className="sr-only">
            {t('answerLabel')}
          </label>
          <textarea
            id={`inbox-answer-${question.id}`}
            value={answerBody}
            onChange={(e) => setAnswerBody(e.target.value)}
            placeholder={t('answerPlaceholder')}
            rows={2}
            className="w-full rounded border border-border bg-surface px-2 py-1 text-xs text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
          <div className="flex items-center gap-2">
            <span className="flex-1" />
            <Button size="sm" type="submit" loading={busy || refreshing} disabled={!answerBody.trim()}>
              {t('answer')}
            </Button>
          </div>
        </form>
      ) : null}
    </li>
  );
}
