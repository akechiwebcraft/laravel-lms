'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { Route } from 'next';
import { useTranslations } from 'next-intl';
import type { Attempt, AttemptQuestionView, AttemptSectionView, SaveAnswerDto } from '@akechi/contracts';
import { isAnswered } from '@akechi/contracts';
import { Button, ConfirmDialog, controlClass } from '@akechi/ui';
import { Icon } from '../../../../../components/ui/icon';
import { IntegrityReporter } from '../../../../../components/integrity-reporter';
import { problemMessage } from '../../../../../lib/problem';
import { useRefresh } from '../../../../../lib/use-refresh';

const AUTOSAVE_MS = 10_000;

/**
 * The sitting: one question at a time, a palette to move between them, an autosave every ten
 * seconds, and a countdown.
 *
 * **The countdown is a rendering, not the rule.** It is seeded from the server's
 * `remainingSeconds` and re-seeded from every save response, so a browser clock that is minutes
 * out drifts for at most one autosave interval — and when it reaches zero the client asks the
 * server to submit rather than deciding anything itself. The server would have refused a late
 * answer regardless; this only makes the refusal visible before the candidate keeps typing.
 *
 * Unsaved work is flushed on question change and on submit, so the ten-second interval is the
 * worst case for a crash, not the granularity of what is kept.
 */
export function AttemptClient({ attempt }: { attempt: Attempt }) {
  const t = useTranslations('attempt');
  const { refresh, refreshing } = useRefresh();

  const [questions, setQuestions] = useState<AttemptQuestionView[]>(attempt.questions);
  const [index, setIndex] = useState(0);
  const [remaining, setRemaining] = useState<number | null>(attempt.remainingSeconds);
  /** Per-section clocks (FR-ASM-6), re-seeded from every save response like the paper's own. */
  const [sections, setSections] = useState<AttemptSectionView[]>(attempt.sections);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  /** Question ids with changes not yet sent. A ref, so the timer never re-subscribes. */
  const dirty = useRef<Set<string>>(new Set());
  const latest = useRef<AttemptQuestionView[]>(questions);
  latest.current = questions;
  const done = attempt.status !== 'IN_PROGRESS';

  const flush = useCallback(async () => {
    if (done || dirty.current.size === 0) return;
    const ids = [...dirty.current];
    dirty.current.clear();
    const answers: SaveAnswerDto[] = ids.flatMap((id) => {
      const question = latest.current.find((candidate) => candidate.id === id);
      if (!question) return [];
      return [
        {
          questionId: id,
          selectedOptionIds: question.selectedOptionIds,
          textAnswer: question.textAnswer,
          numericAnswer: question.numericAnswer,
          // Only where the type has gaps: the API refuses these on anything else, deliberately,
          // so sending an empty array on every question would turn every autosave into a 400.
          ...(question.type === 'FILL_BLANK' ? { blankResponses: question.blankResponses } : {}),
          markedForReview: question.markedForReview,
        },
      ];
    });
    if (answers.length === 0) return;

    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/assess/attempts/${attempt.id}/answers`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ answers }),
      });
      if (!res.ok) {
        // The commonest failure here is "time is up", and the server has already submitted the
        // attempt by the time it says so — so re-read rather than leave a dead page on screen.
        setError(await problemMessage(res));
        refresh();
        return;
      }
      const body = (await res.json()) as { data: Attempt };
      setRemaining(body.data.remainingSeconds);
      setSections(body.data.sections);
      setSavedAt(new Date());
    } catch {
      // The work stays dirty, so the next tick tries again.
      ids.forEach((id) => dirty.current.add(id));
      setError(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  }, [attempt.id, done, refresh, t]);

  // Autosave.
  useEffect(() => {
    if (done) return;
    const timer = setInterval(() => void flush(), AUTOSAVE_MS);
    return () => clearInterval(timer);
  }, [done, flush]);

  /**
   * Warn before the tab closes on an unfinished sitting.
   *
   * Autosave bounds the loss at ten seconds, and ten seconds of an exam is a question. Closing
   * the tab, hitting Back, or following a link took that silently — the learner found out when
   * their result came back short. The browser's own dialog is the only mechanism that can
   * interrupt a navigation the page did not initiate, so it is the right tool here even though
   * it is unstyled and its wording cannot be set (browsers ignore custom text, deliberately).
   *
   * `dirty` is a ref, so this handler reads the state at the moment it fires rather than at the
   * moment it was attached. Registered for the whole sitting rather than only when there is
   * unsaved work: leaving an in-progress exam is worth confirming even with everything saved,
   * because the clock keeps running whether or not the tab is open.
   *
   * `flush()` is also attempted on the way out. It will usually not finish — the browser is
   * already tearing down — but when it does it costs the learner nothing and saves the answer.
   */
  useEffect(() => {
    if (done) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      void flush();
      e.preventDefault();
      // Legacy channel: Chrome and Safari still want a truthy returnValue to show the prompt.
      e.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [done, flush]);

  // The countdown. Purely a display: the server decides, and zero triggers a submit request.
  const submitRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    if (done || remaining === null) return;
    if (remaining <= 0) {
      submitRef.current();
      return;
    }
    const timer = setTimeout(() => {
      setRemaining((value) => (value === null ? null : value - 1));
      // Section clocks tick on the same beat. Like the paper's own countdown these are a
      // rendering: the server refuses a late answer whatever the browser believes.
      setSections((prev) =>
        prev.map((section) =>
          section.remainingSeconds === null || section.remainingSeconds <= 0
            ? section
            : {
                ...section,
                remainingSeconds: section.remainingSeconds - 1,
                expired: section.remainingSeconds - 1 <= 0,
              },
        ),
      );
    }, 1_000);
    return () => clearTimeout(timer);
  }, [done, remaining]);

  /**
   * Send the sitting.
   *
   * Takes no `auto` flag any more, and confirms nothing. It used to do both: a `window.confirm`
   * lived inside here, skipped when the timer submitted on the learner's behalf. That put the
   * most consequential action a learner takes behind a dialog which cannot be styled, cannot be
   * translated, cannot list *which* questions are unanswered, is announced with no relationship
   * to the button that triggered it, and is suppressed outright by some mobile browsers —
   * turning "confirm before submitting" into "submit".
   *
   * Asking is now the caller's job (`<ConfirmDialog>` below), which is also what untangles the
   * two paths: the timer never wanted to ask, and the button wants to ask properly.
   */
  const submit = useCallback(async () => {
    if (done || submitting) return;
    setSubmitting(true);
    await flush();
    try {
      const res = await fetch(`/api/assess/attempts/${attempt.id}/submit`, { method: 'POST' });
      if (!res.ok) throw new Error(await problemMessage(res));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveFailed'));
    } finally {
      setSubmitting(false);
    }
  }, [attempt.id, done, flush, refresh, submitting, t]);
  submitRef.current = () => void submit();

  function change(id: string, patch: Partial<AttemptQuestionView>) {
    dirty.current.add(id);
    setQuestions((prev) =>
      prev.map((question) =>
        question.id === id
          ? { ...question, ...patch, answered: isAnswered({ ...question, ...patch }) }
          : question,
      ),
    );
  }

  function goTo(next: number) {
    void flush();
    setIndex(next);
  }

  const question = questions[index];
  if (done) return <SubmittedView attempt={attempt} answered={questions.filter((q) => q.answered).length} />;
  if (!question) return null;

  const section = sections.find((candidate) => candidate.position === question.sectionPosition);
  // The section's own clock, when it has one. `sectionExpired` came from the server; the ticking
  // copy takes over from there, so the box locks the moment the clock hits zero rather than at
  // the next autosave.
  const sectionOver = question.sectionExpired || section?.expired === true;
  // Computed from `questions` rather than the `latest` ref, because this drives what the review
  // dialog renders and the ref is deliberately not reactive.
  const unanswered = questions.filter((q) => !q.answered);

  return (
    <section aria-labelledby="attempt-heading" className="mx-auto w-full max-w-3xl">
      {/* E28: while the sitting is open, the browser reports what it can honestly observe.
          Nothing here blocks anything — the signals go to a human marker, and the footnote at
          the bottom of this screen tells the candidate it is happening. */}
      <IntegrityReporter attemptId={attempt.id} active={!done} />
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 id="attempt-heading" className="text-xl font-semibold text-fg">
            {attempt.title}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            {t('attemptNo', { no: attempt.attemptNo })} · {t('marks', { marks: attempt.totalMarks })}
          </p>
        </div>
        <div className="text-end">
          {remaining !== null ? (
            <p
              // Announced politely rather than assertively: a per-second alert would make the
              // page unusable with a screen reader. The last minute is what actually matters.
              aria-live={remaining <= 60 ? 'polite' : 'off'}
              className={`font-mono text-lg font-semibold ${remaining <= 60 ? 'text-danger' : 'text-fg'}`}
            >
              {formatClock(remaining)}
            </p>
          ) : (
            <p className="text-sm text-fg-muted">{t('untimed')}</p>
          )}
          <p className="mt-1 text-xs text-fg-muted">
            {saving
              ? t('saving')
              : savedAt
                ? t('savedAt', { time: savedAt.toLocaleTimeString() })
                : t('notSaved')}
          </p>
        </div>
      </header>

      {error ? (
        <p role="alert" className="mb-4 rounded-md border border-danger/40 p-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {/* The palette. Buttons, so it is reachable by keyboard — and disabled outright when the
          paper locks navigation, which is a rule of the paper rather than a UI preference. */}
      <nav aria-label={t('palette')} className="mb-4 flex flex-wrap gap-2">
        {questions.map((candidate, position) => (
          <button
            key={candidate.id}
            type="button"
            disabled={attempt.navigationLocked && position !== index}
            aria-current={position === index ? 'true' : undefined}
            onClick={() => goTo(position)}
            className={`h-9 w-9 rounded-md border text-sm font-medium disabled:opacity-40 ${
              position === index
                ? 'border-brand bg-brand text-white'
                : candidate.markedForReview
                  ? 'border-warning text-warning'
                  : candidate.answered
                    ? 'border-success text-success'
                    : 'border-border text-fg-muted'
            }`}
          >
            <span className="sr-only">
              {t('paletteItem', {
                no: position + 1,
                state: candidate.markedForReview
                  ? t('state.review')
                  : candidate.answered
                    ? t('state.answered')
                    : t('state.blank'),
              })}
            </span>
            <span aria-hidden>{position + 1}</span>
          </button>
        ))}
      </nav>

      <article className="rounded-lg border border-border bg-surface p-4">
        <p className="text-xs text-fg-muted">
          {question.sectionTitle} · {t('questionNo', { no: index + 1, total: questions.length })} ·{' '}
          {t('marks', { marks: question.marks })}
          {question.negativeMarks > 0 ? ` · ${t('negative', { marks: question.negativeMarks })}` : ''}
          {section?.remainingSeconds != null && !sectionOver
            ? ` · ${t('sectionRemaining', { clock: formatClock(section.remainingSeconds) })}`
            : ''}
        </p>
        {sectionOver ? (
          <p
            role="status"
            className="mt-2 rounded-md border border-border bg-surface-muted px-3 py-2 text-xs text-fg"
          >
            {t('sectionOver', { section: question.sectionTitle })}
          </p>
        ) : null}
        <h2 className="mt-2 text-base font-medium text-fg">{question.stem}</h2>

        <div className="mt-4">
          <QuestionInput
            question={question}
            locked={sectionOver}
            onChange={(patch) => change(question.id, patch)}
          />
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-sm text-fg">
            <input
              type="checkbox"
              checked={question.markedForReview}
              disabled={sectionOver}
              onChange={(e) => change(question.id, { markedForReview: e.target.checked })}
              className="h-4 w-4 rounded border-border text-brand focus:ring-brand"
            />
            {t('markForReview')}
          </label>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              disabled={index === 0 || attempt.navigationLocked}
              onClick={() => goTo(index - 1)}
            >
              <Icon name="ChevronDown" size={16} className="rotate-90" />
              {t('previous')}
            </Button>
            <Button
              variant="secondary"
              disabled={index === questions.length - 1}
              onClick={() => goTo(index + 1)}
            >
              {t('next')}
              <Icon name="ChevronDown" size={16} className="-rotate-90" />
            </Button>
          </div>
        </div>
      </article>

      <div className="mt-5 flex justify-end">
        <Button loading={submitting || refreshing} onClick={() => setConfirmOpen(true)}>
          {t('submit.action')}
        </Button>
      </div>

      {/*
        Review before submitting, which the `window.confirm` this replaced could not offer: it
        can hold only one string, so the only thing it could say was a count. A learner told
        "3 unanswered" still has to find them; a learner given three buttons can go and answer
        them, which is the entire point of asking.
      */}
      <ConfirmDialog
        open={confirmOpen}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          void submit();
        }}
        title={t('submit.action')}
        description={t('submit.confirm', { unanswered: unanswered.length })}
        confirmLabel={t('submit.action')}
        cancelLabel={t('submit.keepWorking')}
        loading={submitting || refreshing}
      >
        {unanswered.length > 0 ? (
          <>
            <p className="mb-2 text-sm font-medium text-fg">{t('submit.unansweredHeading')}</p>
            <ul className="flex flex-wrap gap-1.5">
              {unanswered.map((question) => (
                <li key={question.id}>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setConfirmOpen(false);
                      goTo(questions.indexOf(question));
                    }}
                    aria-label={t('submit.goToQuestion', { number: questions.indexOf(question) + 1 })}
                  >
                    {questions.indexOf(question) + 1}
                  </Button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </ConfirmDialog>

      {/* Told plainly, on the screen, while it is happening. A silent observer during an exam is
          exactly the kind of thing that should never be a surprise afterwards. */}
      {!done && <p className="mt-4 text-xs text-fg-muted">{t('integrityNotice')}</p>}
    </section>
  );
}

function QuestionInput({
  question,
  locked,
  onChange,
}: {
  question: AttemptQuestionView;
  /** The section's time is up — the server refuses these answers, so the page stops offering them. */
  locked: boolean;
  onChange: (patch: Partial<AttemptQuestionView>) => void;
}) {
  const t = useTranslations('attempt');
  const inputClass = controlClass('md');

  /**
   * Putting things in order, without drag-and-drop.
   *
   * Move-up/move-down buttons rather than a drop zone: a drag gesture has no keyboard equivalent
   * and does not exist on a phone, and this is an exam — "you needed a mouse" is not an acceptable
   * reason to lose a mark. The buttons are the whole interaction, not a fallback beside one.
   */
  if (question.type === 'ORDERING') {
    // Unanswered means "as presented"; once they move something the stored order takes over.
    const order =
      question.selectedOptionIds.length === question.options.length
        ? question.selectedOptionIds
        : question.options.map((option) => option.id);
    const move = (from: number, to: number) => {
      if (to < 0 || to >= order.length) return;
      const next = [...order];
      const [moved] = next.splice(from, 1);
      if (moved) next.splice(to, 0, moved);
      onChange({ selectedOptionIds: next });
    };
    return (
      <fieldset disabled={locked}>
        <legend className="mb-2 text-sm font-medium text-fg">{t('putInOrder')}</legend>
        <ol className="space-y-2">
          {order.map((id, position) => {
            const option = question.options.find((candidate) => candidate.id === id);
            if (!option) return null;
            return (
              <li
                key={id}
                className="flex items-center gap-2 rounded-md border border-border p-3 text-sm text-fg"
              >
                <span aria-hidden="true" className="w-5 shrink-0 text-fg-muted">
                  {position + 1}.
                </span>
                <span className="flex-1">{option.text}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={locked || position === 0}
                  aria-label={t('moveUp', { item: option.text })}
                  onClick={() => move(position, position - 1)}
                >
                  <Icon name="ChevronUp" size={16} />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={locked || position === order.length - 1}
                  aria-label={t('moveDown', { item: option.text })}
                  onClick={() => move(position, position + 1)}
                >
                  <Icon name="ChevronDown" size={16} />
                </Button>
              </li>
            );
          })}
        </ol>
      </fieldset>
    );
  }

  /**
   * Matching, as one `<select>` per prompt.
   *
   * A native select is reachable by keyboard, announced with its label, and on a phone opens the
   * platform's own picker — all of which a drag-to-connect canvas gives up. The prompts carry no
   * ids (the server withholds them, since a prompt's id would give away its pair), so the answer
   * for prompt *i* is stored at index *i*.
   */
  if (question.type === 'MATCH') {
    const answers = question.prompts.map((_, index) => question.selectedOptionIds[index] ?? '');
    return (
      <fieldset disabled={locked} className="space-y-3">
        <legend className="mb-1 text-sm font-medium text-fg">{t('matchPairs')}</legend>
        {question.prompts.map((prompt) => (
          <div key={prompt.index} className="grid gap-2 sm:grid-cols-2 sm:items-center">
            <label htmlFor={`match-${question.id}-${prompt.index}`} className="text-sm text-fg">
              {prompt.text}
            </label>
            <select
              id={`match-${question.id}-${prompt.index}`}
              disabled={locked}
              value={answers[prompt.index] ?? ''}
              onChange={(event) => {
                const next = [...answers];
                next[prompt.index] = event.target.value;
                // Each right-hand item can only be used once — the server refuses a repeat, so the
                // page clears the other slot rather than letting them build a rejected answer.
                onChange({
                  selectedOptionIds: next.map((id, index) =>
                    index !== prompt.index && id === event.target.value ? '' : id,
                  ),
                });
              }}
              className={inputClass}
            >
              <option value="">{t('choosePair')}</option>
              {question.options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.text}
                </option>
              ))}
            </select>
          </div>
        ))}
      </fieldset>
    );
  }

  if (question.type === 'FILL_BLANK') {
    return (
      <fieldset disabled={locked} className="space-y-3">
        <legend className="mb-1 text-sm font-medium text-fg">{t('fillTheGaps')}</legend>
        {Array.from({ length: question.blankCount }, (_, gap) => (
          <div key={gap} className="space-y-1.5">
            <label htmlFor={`gap-${question.id}-${gap}`} className="block text-sm text-fg">
              {t('gap', { n: gap + 1 })}
            </label>
            <input
              id={`gap-${question.id}-${gap}`}
              disabled={locked}
              value={question.blankResponses[gap] ?? ''}
              onChange={(event) => {
                const next = Array.from(
                  { length: question.blankCount },
                  (_, index) => question.blankResponses[index] ?? '',
                );
                next[gap] = event.target.value;
                onChange({ blankResponses: next });
              }}
              className={inputClass}
            />
          </div>
        ))}
      </fieldset>
    );
  }

  if (question.options.length > 0) {
    const multiple = question.type === 'MSQ';
    return (
      <fieldset disabled={locked}>
        <legend className="sr-only">{t('chooseAnswer')}</legend>
        <ul className="space-y-2">
          {question.options.map((option) => (
            <li key={option.id}>
              <label className="flex items-start gap-3 rounded-md border border-border p-3 text-sm text-fg">
                <input
                  type={multiple ? 'checkbox' : 'radio'}
                  name={`question-${question.id}`}
                  checked={question.selectedOptionIds.includes(option.id)}
                  onChange={(e) =>
                    onChange({
                      selectedOptionIds: multiple
                        ? e.target.checked
                          ? [...question.selectedOptionIds, option.id]
                          : question.selectedOptionIds.filter((id) => id !== option.id)
                        : [option.id],
                    })
                  }
                  className="mt-0.5 h-4 w-4 border-border text-brand focus:ring-brand"
                />
                {option.text}
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
    );
  }

  if (question.type === 'NUMERIC') {
    return (
      <>
        <label htmlFor={`answer-${question.id}`} className="mb-1.5 block text-sm font-medium text-fg">
          {t('yourAnswer')}
        </label>
        <input
          id={`answer-${question.id}`}
          type="number"
          inputMode="decimal"
          disabled={locked}
          value={question.numericAnswer ?? ''}
          onChange={(e) => onChange({ numericAnswer: e.target.value === '' ? null : Number(e.target.value) })}
          className={inputClass}
        />
      </>
    );
  }

  return (
    <>
      <label htmlFor={`answer-${question.id}`} className="mb-1.5 block text-sm font-medium text-fg">
        {t('yourAnswer')}
      </label>
      <textarea
        id={`answer-${question.id}`}
        rows={question.type === 'ESSAY' ? 10 : 3}
        disabled={locked}
        value={question.textAnswer ?? ''}
        onChange={(e) => onChange({ textAnswer: e.target.value })}
        className={`${inputClass} min-h-[4.5rem] py-2`}
      />
    </>
  );
}

function SubmittedView({ attempt, answered }: { attempt: Attempt; answered: number }) {
  const t = useTranslations('attempt');
  return (
    <section aria-labelledby="submitted-heading" className="mx-auto w-full max-w-lg text-center">
      <Icon name="ClipboardCheck" size={40} className="mx-auto text-success" aria-hidden />
      <h1 id="submitted-heading" className="mt-3 text-xl font-semibold text-fg">
        {attempt.autoSubmitted ? t('submitted.autoTitle') : t('submitted.title')}
      </h1>
      <p className="mt-2 text-sm text-fg-muted">
        {t('submitted.body', { answered, total: attempt.questions.length })}
      </p>
      {/* No score here: this screen renders the moment the paper is handed in, and the marks may
          not be released yet — the result page is where that question is answered honestly. */}
      <p className="mt-2 text-sm text-fg-muted">{t('submitted.resultsPending')}</p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
        <Link
          href={`/learn/attempts/${attempt.id}/result` as Route}
          className="inline-flex h-10 items-center rounded-md border border-border px-4 text-sm font-medium text-fg hover:border-brand hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {t('submitted.seeResult')}
        </Link>
        <Link
          href="/learn/assessments"
          className="inline-flex h-10 items-center rounded-md bg-brand px-4 text-sm font-medium text-white hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {t('submitted.back')}
        </Link>
      </div>
    </section>
  );
}

function formatClock(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
