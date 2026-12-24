'use client';

import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { ApplyOutlineResult, Course, CourseLevel, CourseOutlineResult } from '@akechi/contracts';
import { countOutline } from '@akechi/contracts';
import { Button, controlClass, useCan } from '@akechi/ui';
import { Icon } from '../../../../../components/ui/icon';
import { problemMessage } from '../../../../../lib/problem';
import { useRefresh } from '../../../../../lib/use-refresh';

const LEVELS: CourseLevel[] = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'];

/**
 * "Suggest an outline" — the teacher-facing surface for AI course generation (E12.2).
 *
 * Three rules from docs/13 §1.1 are visible in this component, not just honoured by the API:
 *
 *  - **The feature hides when it cannot work.** The page renders this panel only when
 *    `GET /ai/status` says `available` (no provider configured, or budget spent, means no
 *    panel at all) — never a button that 503s (rule 6).
 *  - **Output is a draft.** A suggestion is displayed and nothing else. It reaches the
 *    course only when the teacher presses Add, which calls the ordinary, permission-gated
 *    structure API — the same authority as typing the modules by hand (rule 4).
 *  - **Provenance is shown, not hidden.** The teacher sees which model produced a
 *    suggestion, which prompt version, and whether it came from cache.
 *
 * Applying is additive: the outline is appended after whatever the course already has, so
 * pressing Add on a course with content cannot destroy it.
 */
export function OutlineSuggestionPanel({ course }: { course: Course }) {
  const t = useTranslations('aiOutline');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const { can } = useCan();
  const formId = useId();

  const [topic, setTopic] = useState(course.title);
  const [level, setLevel] = useState<CourseLevel>(course.level);
  const [hours, setHours] = useState('');
  const [notes, setNotes] = useState('');

  const [generating, setGenerating] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CourseOutlineResult | null>(null);
  const [applied, setApplied] = useState<ApplyOutlineResult | null>(null);

  const canApply = can('course.module.create') && can('course.unit.create') && can('course.lesson.create');

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    if (topic.trim().length < 3) return;
    setGenerating(true);
    setError(null);
    setApplied(null);
    try {
      const parsedHours = Number.parseInt(hours, 10);
      const res = await fetch('/api/ai/course-outline', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          topic: topic.trim(),
          level,
          ...(Number.isFinite(parsedHours) && parsedHours > 0 ? { hours: parsedHours } : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setResult((await res.json()) as CourseOutlineResult);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error && err.message ? err.message : t('generateError'));
    } finally {
      setGenerating(false);
    }
  }

  async function apply() {
    if (!result) return;
    setApplying(true);
    setError(null);
    try {
      const res = await fetch(`/api/structure/courses/${course.id}/structure/apply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ outline: result.outline }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setApplied((await res.json()) as ApplyOutlineResult);
      setResult(null);
      refresh(); // the outline editor above re-renders from fresh server state
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('applyError'));
    } finally {
      setApplying(false);
    }
  }

  const counts = result ? countOutline(result.outline) : null;

  return (
    <section aria-labelledby="ai-outline-heading" className="mx-auto mt-8 w-full max-w-3xl">
      <h2 id="ai-outline-heading" className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-fg">
        <Icon name="Sparkles" size={15} aria-hidden />
        {t('title')}
      </h2>
      <p className="mb-3 text-xs text-fg-muted">{t('subtitle')}</p>

      <form className="rounded-lg border border-border bg-surface p-3" onSubmit={(e) => void generate(e)}>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <div className="min-w-0 flex-1 sm:min-w-[16rem]">
            <label htmlFor={`${formId}-topic`} className="mb-1 block text-xs font-medium text-fg">
              {t('topicLabel')}
            </label>
            <input
              id={`${formId}-topic`}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={t('topicPlaceholder')}
              className={controlClass('sm', 'w-full')}
            />
          </div>
          <div>
            <label htmlFor={`${formId}-level`} className="mb-1 block text-xs font-medium text-fg">
              {t('levelLabel')}
            </label>
            <select
              id={`${formId}-level`}
              value={level}
              onChange={(e) => setLevel(e.target.value as CourseLevel)}
              className={controlClass('sm')}
            >
              {LEVELS.map((l) => (
                <option key={l} value={l}>
                  {t(`level.${l}`)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${formId}-hours`} className="mb-1 block text-xs font-medium text-fg">
              {t('hoursLabel')}
            </label>
            <input
              id={`${formId}-hours`}
              type="number"
              inputMode="numeric"
              min={1}
              max={500}
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              placeholder={t('hoursPlaceholder')}
              className={controlClass('sm', 'w-24')}
            />
          </div>
        </div>

        <div className="mt-3">
          <label htmlFor={`${formId}-notes`} className="mb-1 block text-xs font-medium text-fg">
            {t('notesLabel')}
          </label>
          <textarea
            id={`${formId}-notes`}
            rows={2}
            maxLength={2000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t('notesPlaceholder')}
            className="w-full rounded-md border border-border bg-surface px-2 py-1.5 text-sm text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
        </div>

        <div className="mt-3 flex items-center gap-2">
          <Button
            type="submit"
            size="sm"
            loading={generating || refreshing}
            disabled={topic.trim().length < 3}
          >
            {generating ? t('generating') : t('generate')}
          </Button>
          <p className="text-xs text-fg-muted">{t('draftNote')}</p>
        </div>
      </form>

      {error ? (
        <p className="mt-3 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}

      {applied ? (
        <p
          className="mt-3 rounded-md border border-border bg-surface px-3 py-2 text-sm text-fg"
          role="status"
        >
          {t('appliedSummary', { modules: applied.modules, units: applied.units, lessons: applied.lessons })}
        </p>
      ) : null}

      {result && counts ? (
        <div className="mt-3 rounded-lg border border-border bg-surface p-3">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-medium text-fg">
              {t('previewTitle', { modules: counts.modules, units: counts.units, lessons: counts.lessons })}
            </p>
            <p className="text-xs text-fg-muted">
              {t('provenance', {
                provider: result.provenance.provider,
                model: result.provenance.model,
                promptVersion: result.provenance.promptVersion,
              })}
              {result.provenance.cached ? ` · ${t('fromCache')}` : null}
            </p>
          </div>

          <ol className="space-y-2">
            {result.outline.modules.map((module, mi) => (
              <li key={`${module.title}-${mi}`} className="rounded-md border border-border p-2">
                <p className="text-sm font-medium text-fg">{module.title}</p>
                <ol className="mt-1 space-y-1 ps-3">
                  {module.units.map((unit, ui) => (
                    <li key={`${unit.title}-${ui}`}>
                      <p className="text-xs font-medium text-fg">{unit.title}</p>
                      <ul className="mt-0.5 space-y-0.5 ps-3">
                        {unit.lessons.map((lesson, li) => (
                          <li
                            key={`${lesson.title}-${li}`}
                            className="flex items-center gap-2 text-xs text-fg"
                          >
                            <span className="min-w-0 flex-1 truncate">{lesson.title}</span>
                            <span className="shrink-0 rounded bg-surface-muted px-1 py-0.5 text-caption text-fg">
                              {t(`kind.${lesson.kind}`)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ol>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {canApply ? (
              <Button size="sm" loading={applying || refreshing} onClick={() => void apply()}>
                {applying ? t('applying') : t('apply')}
              </Button>
            ) : (
              <p className="text-xs text-fg-muted">{t('applyDenied')}</p>
            )}
            <Button size="sm" variant="ghost" onClick={() => setResult(null)} disabled={applying}>
              {tc('cancel')}
            </Button>
            <p className="text-xs text-fg-muted">{t('applyNote')}</p>
          </div>
        </div>
      ) : null}
    </section>
  );
}
