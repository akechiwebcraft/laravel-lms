'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { AiStatus, AssessmentQuestion, QuestionBank, QuestionList } from '@akechi/contracts';
import { Breadcrumbs, Button, Can, controlClass, EmptyState, useConfirm } from '@akechi/ui';
import { Icon } from '../../../../../components/ui/icon';
import { ListPagination } from '../../../../../components/ui/list-pagination';
import { RouteLink } from '../../../../../components/ui/route-link';
import { pageCountOf, pageHref } from '../../../../../lib/page-href';
import { QuestionDialog } from './question-dialog';
import { QuestionSuggestionPanel } from './question-suggestion-panel';
import { useRefresh } from '../../../../../lib/use-refresh';

/**
 * The questions in a bank: a filter bar, the list, and the editor.
 *
 * A row shows the stem, the type, the marks and — for option types — which option is the key.
 * Showing the key in the list is deliberate: this page is behind `assess.question.view`, whose
 * whole purpose is authoring, and an author scanning for a mis-keyed question should not have to
 * open ten dialogs to find it.
 */
export function QuestionsClient({
  bank,
  initial,
  filters,
  aiStatus,
}: {
  bank: QuestionBank;
  initial: QuestionList;
  filters: { type: string; difficulty: string; q: string };
  /** Null when this deployment has no AI, or the budget is spent — then no panel is shown. */
  aiStatus: AiStatus | null;
}) {
  const t = useTranslations('questionBanks');
  // Breadcrumb labels come from the nav registry's own namespace, so a crumb can never disagree
  // with the sidebar entry that leads to the same place.
  const tn = useTranslations('nav');
  const { refresh } = useRefresh();
  const [editing, setEditing] = useState<AssessmentQuestion | null>(null);
  const [open, setOpen] = useState(false);
  const pageCount = pageCountOf(initial);
  const filtered = Boolean(filters.q || filters.type || filters.difficulty);

  return (
    <section aria-labelledby="questions-heading" className="mx-auto w-full max-w-3xl">
      {/*
        Replaces a single hand-rolled back link. Four levels deep, one link up was not enough to
        orient anyone arriving from search, the ⌘K palette or a notification — all of which land
        here directly rather than by walking down from the admin index.
      */}
      <Breadcrumbs
        items={[
          { label: tn('admin'), href: '/admin' },
          { label: tn('questionBanks'), href: '/admin/question-banks' },
          { label: bank.name },
        ]}
        label={t('breadcrumb')}
        linkAs={RouteLink}
      />

      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="questions-heading" className="text-xl font-semibold text-fg">
            {bank.name}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('questionCount', { count: bank.questionCount })}</p>
        </div>
        <Can permission="assess.question.create">
          <Button
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <Icon name="Plus" size={16} />
            {t('addQuestion')}
          </Button>
        </Can>
      </header>

      {aiStatus ? <QuestionSuggestionPanel bankId={bank.id} status={aiStatus} /> : null}

      {/* A plain GET form: submitting rewrites the URL and the server re-renders the list. */}
      <form
        method="get"
        role="search"
        aria-label={t('filters.label')}
        className="mb-4 grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-3"
      >
        <div className="space-y-1.5 sm:col-span-3">
          <label htmlFor="question-q" className="block text-sm font-medium text-fg">
            {t('filters.search')}
          </label>
          <input
            id="question-q"
            name="q"
            type="search"
            defaultValue={filters.q}
            className={controlClass('md')}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="question-type" className="block text-sm font-medium text-fg">
            {t('filters.type')}
          </label>
          <select id="question-type" name="type" defaultValue={filters.type} className={controlClass('md')}>
            <option value="">{t('filters.anyType')}</option>
            {(['MCQ', 'MSQ', 'TRUE_FALSE', 'NUMERIC', 'SHORT_ANSWER', 'ESSAY'] as const).map((type) => (
              <option key={type} value={type}>
                {t(`type.${type}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="question-difficulty" className="block text-sm font-medium text-fg">
            {t('filters.difficulty')}
          </label>
          <select
            id="question-difficulty"
            name="difficulty"
            defaultValue={filters.difficulty}
            className={controlClass('md')}
          >
            <option value="">{t('filters.anyDifficulty')}</option>
            {(['EASY', 'MEDIUM', 'HARD'] as const).map((d) => (
              <option key={d} value={d}>
                {t(`difficulty.${d}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-end">
          <Button type="submit" variant="secondary">
            {t('filters.apply')}
          </Button>
        </div>
      </form>

      {initial.items.length === 0 ? (
        <EmptyState
          title={t('empty.noQuestions')}
          description={filtered ? t('empty.filtered') : t('empty.addFirst')}
          // Filtered-empty and genuinely-empty need different ways out: clear the filters, or
          // write the first question.
          action={
            filtered
              ? { label: t('filters.clear'), href: `/admin/question-banks/${bank.id}` }
              : {
                  label: t('addQuestion'),
                  onClick: () => {
                    setEditing(null);
                    setOpen(true);
                  },
                }
          }
        />
      ) : (
        <ul className="space-y-3">
          {initial.items.map((question) => (
            <QuestionRow
              key={question.id}
              question={question}
              onEdit={() => {
                setEditing(question);
                setOpen(true);
              }}
              onDeleted={() => refresh()}
            />
          ))}
        </ul>
      )}

      {/*
        A bank pages at 20. Before this, question 21 existed, counted towards the paper an author
        was building, and could not be opened, edited or re-keyed from anywhere in the product —
        the screen said "Page 1 of 3" and stopped there.
      */}
      <ListPagination
        page={initial.page}
        pageCount={pageCount}
        label={t('pagination')}
        hrefFor={(n) => pageHref(`/admin/question-banks/${bank.id}`, filters, n)}
      />

      {open ? (
        <QuestionDialog
          bankId={bank.id}
          question={editing}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            refresh();
          }}
        />
      ) : null}
    </section>
  );
}

function QuestionRow({
  question,
  onEdit,
  onDeleted,
}: {
  question: AssessmentQuestion;
  onEdit: () => void;
  onDeleted: () => void;
}) {
  const t = useTranslations('questionBanks');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);

  async function remove() {
    const ok = await confirm({
      title: t('delete.confirmQuestion'),
      description: t('delete.questionBody'),
      confirmLabel: t('delete.action'),
      cancelLabel: tc('cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/assess/questions/${question.id}`, { method: 'DELETE' });
      if (res.ok) onDeleted();
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rounded-lg border border-border bg-surface p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-fg">{question.stem}</p>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded bg-surface-muted px-1.5 py-0.5 text-fg">
              {t(`type.${question.type}`)}
            </span>
            <span className="rounded bg-surface-muted px-1.5 py-0.5 text-fg">
              {t(`difficulty.${question.difficulty}`)}
            </span>
            <span className="text-fg-muted">{t('marksLabel', { marks: question.marks })}</span>
            {question.negativeMarks > 0 ? (
              <span className="text-fg-muted">{t('negativeLabel', { marks: question.negativeMarks })}</span>
            ) : null}
            {question.tags.map((tag) => (
              <span key={tag} className="rounded bg-surface-muted px-1.5 py-0.5 text-fg-muted">
                {tag}
              </span>
            ))}
          </p>
          {question.options.length > 0 ? (
            <ul className="mt-2 space-y-1">
              {question.options.map((option) => (
                <li key={option.id} className="flex items-start gap-2 text-sm text-fg-muted">
                  {/* The key is carried by an icon + text, never by colour alone. */}
                  {option.isCorrect ? (
                    <span className="inline-flex items-center gap-1 text-fg">
                      <Icon name="ClipboardCheck" size={14} className="text-brand" aria-hidden />
                      <span className="sr-only">{t('correctAnswer')}</span>
                    </span>
                  ) : (
                    <span className="w-[14px]" aria-hidden />
                  )}
                  <span className={option.isCorrect ? 'text-fg' : undefined}>{option.text}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {question.acceptedAnswers.length > 0 ? (
            <p className="mt-2 text-sm text-fg-muted">
              {t('acceptedAnswers', { answers: question.acceptedAnswers.join(', ') })}
            </p>
          ) : null}
          {question.numericAnswer !== null ? (
            <p className="mt-2 text-sm text-fg-muted">
              {t('numericAnswerLabel', {
                value: question.numericAnswer,
                tolerance: question.numericTolerance ?? 0,
              })}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Can permission="assess.question.update">
            <Button
              size="sm"
              variant="ghost"
              onClick={onEdit}
              aria-label={`${t('form.editQuestion')}: ${question.stem}`}
            >
              <Icon name="FileEdit" size={16} />
            </Button>
          </Can>
          <Can permission="assess.question.delete">
            <Button
              size="sm"
              variant="ghost"
              loading={busy}
              onClick={() => void remove()}
              aria-label={`${t('delete.action')}: ${question.stem}`}
            >
              <Icon name="Trash2" size={16} />
            </Button>
          </Can>
        </div>
      </div>
    </li>
  );
}
