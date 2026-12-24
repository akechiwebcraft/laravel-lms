'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { AiStatus, CreateQuestionDto, QuestionSetResult } from '@akechi/contracts';
import { AI_QUESTION_TYPES } from '@akechi/contracts';
import { Button, Can, controlClass } from '@akechi/ui';
import { problemMessage } from '../../../../../lib/problem';
import { useRefresh } from '../../../../../lib/use-refresh';

/**
 * Suggested questions (E12.4).
 *
 * The panel is **preview, then add one at a time**. Not "add all": a question is something a
 * candidate is marked against, and a teacher who reviewed five and pressed one button has not
 * really reviewed five. Each add goes through the ordinary
 * `POST /question-banks/:id/questions` under `assess.question.create` — the generator writes
 * nothing, and there is no path by which an unread question reaches a paper.
 *
 * When the API reports AI unavailable the panel is not rendered at all (see the page): a button
 * that is going to fail is worse than an absent one.
 */
const LEVELS = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const;
const DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD'] as const;

export function QuestionSuggestionPanel({ bankId, status }: { bankId: string; status: AiStatus }) {
  const t = useTranslations('questionBanks');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    topic: '',
    level: 'BEGINNER' as (typeof LEVELS)[number],
    count: '5',
    difficulty: '' as '' | (typeof DIFFICULTIES)[number],
    marks: '1',
    types: [] as string[],
    notes: '',
  });
  const [result, setResult] = useState<QuestionSetResult | null>(null);
  /** Which suggestions have been added, so a double click cannot add one twice. */
  const [added, setAdded] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [addingIndex, setAddingIndex] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function suggest() {
    setBusy(true);
    setError(null);
    setResult(null);
    setAdded(new Set());
    try {
      const res = await fetch('/api/ai/questions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          topic: form.topic.trim(),
          level: form.level,
          count: Number(form.count) || 5,
          types: form.types,
          ...(form.difficulty ? { difficulty: form.difficulty } : {}),
          ...(form.marks ? { marks: Number(form.marks) } : {}),
          ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
        }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setResult((await res.json()) as QuestionSetResult);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  async function add(question: CreateQuestionDto, index: number) {
    setAddingIndex(index);
    setError(null);
    try {
      const res = await fetch(`/api/assess/question-banks/${bankId}/questions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(question),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setAdded((current) => new Set(current).add(index));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setAddingIndex(null);
    }
  }

  function toggleType(type: string) {
    setForm((current) => ({
      ...current,
      types: current.types.includes(type)
        ? current.types.filter((entry) => entry !== type)
        : [...current.types, type],
    }));
  }

  return (
    <Can permission="ai.generate.question">
      <section className="mb-6 rounded-lg border border-border p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-fg">{t('suggest.title')}</h2>
            <p className="mt-1 text-xs text-fg-muted">{t('suggest.help')}</p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => setOpen((current) => !current)}>
            {open ? tc('cancel') : t('suggest.action')}
          </Button>
        </div>

        {status.budget.warning && !status.budget.exhausted ? (
          <p className="mt-2 text-xs text-warning-text">{t('suggest.budgetWarning')}</p>
        ) : null}

        {error ? (
          <p role="alert" className="mt-2 text-sm text-danger-text">
            {error}
          </p>
        ) : null}

        {open ? (
          <div className="mt-3 space-y-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="suggest-topic" className="block text-xs font-medium text-fg">
                  {t('suggest.topic')}
                </label>
                <input
                  id="suggest-topic"
                  value={form.topic}
                  onChange={(e) => setForm({ ...form, topic: e.target.value })}
                  className={controlClass('md')}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="suggest-level" className="block text-xs font-medium text-fg">
                  {t('suggest.level')}
                </label>
                <select
                  id="suggest-level"
                  value={form.level}
                  onChange={(e) => setForm({ ...form, level: e.target.value as (typeof LEVELS)[number] })}
                  className={controlClass('md')}
                >
                  {LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {t(`suggest.levels.${level}`)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label htmlFor="suggest-count" className="block text-xs font-medium text-fg">
                  {t('suggest.count')}
                </label>
                <input
                  id="suggest-count"
                  type="number"
                  min={1}
                  max={20}
                  value={form.count}
                  onChange={(e) => setForm({ ...form, count: e.target.value })}
                  className={controlClass('md')}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="suggest-marks" className="block text-xs font-medium text-fg">
                  {t('suggest.marks')}
                </label>
                <input
                  id="suggest-marks"
                  type="number"
                  min={0.25}
                  step="0.25"
                  value={form.marks}
                  onChange={(e) => setForm({ ...form, marks: e.target.value })}
                  className={controlClass('md')}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="suggest-difficulty" className="block text-xs font-medium text-fg">
                  {t('suggest.difficulty')}
                </label>
                <select
                  id="suggest-difficulty"
                  value={form.difficulty}
                  onChange={(e) =>
                    setForm({ ...form, difficulty: e.target.value as '' | (typeof DIFFICULTIES)[number] })
                  }
                  className={controlClass('md')}
                >
                  <option value="">{t('suggest.anyDifficulty')}</option>
                  {DIFFICULTIES.map((difficulty) => (
                    <option key={difficulty} value={difficulty}>
                      {t(`difficulty.${difficulty}`)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <fieldset>
              <legend className="text-xs font-medium text-fg">{t('suggest.types')}</legend>
              <p className="mt-0.5 text-xs text-fg-muted">{t('suggest.typesHelp')}</p>
              <div className="mt-2 flex flex-wrap gap-3">
                {AI_QUESTION_TYPES.map((type) => (
                  <label key={type} className="flex items-center gap-1.5 text-sm text-fg">
                    <input
                      type="checkbox"
                      checked={form.types.includes(type)}
                      onChange={() => toggleType(type)}
                    />
                    {t(`type.${type}`)}
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="space-y-1.5">
              <label htmlFor="suggest-notes" className="block text-xs font-medium text-fg">
                {t('suggest.notes')}
              </label>
              <textarea
                id="suggest-notes"
                rows={3}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full rounded-md border border-border bg-surface p-3 text-sm text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
              />
            </div>

            <Button
              loading={busy || refreshing}
              disabled={form.topic.trim().length < 3}
              onClick={() => void suggest()}
            >
              {t('suggest.generate')}
            </Button>
          </div>
        ) : null}

        {result ? (
          <div className="mt-4 border-t border-border pt-3">
            <p className="text-xs text-fg-muted">
              {t('suggest.provenance', {
                model: result.provenance.model,
                source: result.provenance.cached ? t('suggest.cached') : t('suggest.fresh'),
              })}
            </p>
            {/* Said plainly rather than hidden: a teacher told "3 of 5 were usable" knows to look
                harder at the three. */}
            {result.discarded > 0 ? (
              <p className="mt-1 text-xs text-warning-text">
                {t('suggest.discarded', { count: result.discarded })}
              </p>
            ) : null}

            <ul className="mt-3 space-y-3">
              {result.questions.map((question, index) => (
                <li key={index} className="rounded-md border border-border p-3">
                  <p className="text-sm text-fg">{question.stem}</p>
                  <p className="mt-1 text-xs text-fg-muted">
                    {t(`type.${question.type}`)} · {t('marksWorth', { marks: question.marks })} ·{' '}
                    {t(`difficulty.${question.difficulty}`)}
                  </p>
                  {question.options.length > 0 ? (
                    <ul className="mt-2 space-y-0.5">
                      {question.options.map((option, optionIndex) => (
                        <li
                          key={optionIndex}
                          className={
                            option.isCorrect ? 'text-xs font-medium text-success' : 'text-xs text-fg-muted'
                          }
                        >
                          {option.isCorrect ? '✓ ' : '· '}
                          {option.text}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {question.acceptedAnswers.length > 0 ? (
                    <p className="mt-2 text-xs text-fg-muted">
                      {t('suggest.accepts', { answers: question.acceptedAnswers.join(', ') })}
                    </p>
                  ) : null}
                  {question.numericAnswer != null ? (
                    <p className="mt-2 text-xs text-fg-muted">
                      {t('suggest.numeric', {
                        answer: question.numericAnswer,
                        tolerance: question.numericTolerance ?? 0,
                      })}
                    </p>
                  ) : null}
                  {question.solution ? (
                    <p className="mt-2 text-xs text-fg-muted">{question.solution}</p>
                  ) : null}

                  <div className="mt-2">
                    <Can permission="assess.question.create">
                      {added.has(index) ? (
                        <p className="text-xs text-success">{t('suggest.added')}</p>
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={addingIndex === index || refreshing}
                          onClick={() => void add(question, index)}
                        >
                          {t('suggest.add')}
                        </Button>
                      )}
                    </Can>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    </Can>
  );
}
