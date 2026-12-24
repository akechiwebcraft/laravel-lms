'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { HiringRecommendation, Interview, InterviewMode } from '@akechi/contracts';
import { Button, Can, controlClass, EmptyState } from '@akechi/ui';
import { problemMessage } from '../../../lib/problem';
import { useRefresh } from '../../../lib/use-refresh';

const INPUT = controlClass('sm');

const RECOMMENDATIONS: HiringRecommendation[] = ['STRONG_YES', 'YES', 'NO', 'STRONG_NO'];
const MODES: InterviewMode[] = ['ONLINE', 'IN_PERSON', 'PHONE'];

/**
 * Interviews and scorecards (E22).
 *
 * The screen never shows a panellist somebody else's verdict — not because it hides one, but
 * because the API does not send one. `scorecards` arrives already trimmed and `aggregate` arrives
 * null, so there is nothing here to leak and nothing to keep in step.
 */
export function InterviewsClient({
  interviews,
  mine,
  canSchedule,
  members,
}: {
  interviews: Interview[];
  mine: boolean;
  canSchedule: boolean;
  members: { id: string; name: string }[];
}) {
  const t = useTranslations('interviews');
  const { refresh } = useRefresh();
  const [error, setError] = useState<string | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [scoring, setScoring] = useState<string | null>(null);

  async function send(path: string, method: string, body?: unknown, fallback = t('actionError')) {
    setError(null);
    try {
      const res = await fetch(`/api/placement/${path}`, {
        method,
        ...(body === undefined
          ? {}
          : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      });
      if (!res.ok) throw new Error((await problemMessage(res)) || fallback);
      refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
      return false;
    }
  }

  return (
    <section aria-labelledby="interviews-heading" className="mx-auto w-full max-w-4xl">
      <header className="mb-6">
        <h1 id="interviews-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
      </header>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={t('filter')} className="flex gap-2 text-sm">
          <Link
            href={'/interviews?mine=1'}
            className={mine ? 'font-medium text-fg underline' : 'text-fg-muted hover:underline'}
          >
            {t('mine')}
          </Link>
          <Can permission="interview.interview.schedule">
            <Link
              href={'/interviews?mine=0'}
              className={!mine ? 'font-medium text-fg underline' : 'text-fg-muted hover:underline'}
            >
              {t('all')}
            </Link>
          </Can>
        </nav>
        {canSchedule && (
          <Button type="button" variant="secondary" onClick={() => setScheduling((open) => !open)}>
            {scheduling ? t('cancel') : t('schedule')}
          </Button>
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger-text"
        >
          {error}
        </p>
      )}

      {scheduling && (
        <ScheduleForm
          members={members}
          onCancel={() => setScheduling(false)}
          onSubmit={async (values) => {
            if (await send('interviews', 'POST', values)) setScheduling(false);
          }}
        />
      )}

      {interviews.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={mine ? t('empty.bodyMine') : t('empty.body')}
          action={
            canSchedule
              ? { label: t('schedule'), onClick: () => setScheduling(true) }
              : { label: t('empty.cta'), href: '/placements' }
          }
        />
      ) : (
        <ul className="space-y-3">
          {interviews.map((interview) => (
            <li key={interview.id} className="rounded-lg border border-border bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-fg">
                    {interview.candidateName ?? t('unnamedCandidate')}
                    {interview.jobTitle && <span className="text-fg-muted"> · {interview.jobTitle}</span>}
                  </p>
                  <p className="mt-0.5 text-xs text-fg-muted">
                    {t('round', { round: interview.round })} · {interview.kind} ·{' '}
                    {t(`mode.${interview.mode}` as 'mode.ONLINE')} ·{' '}
                    {new Date(interview.scheduledAt).toLocaleString('en-IN')} ·{' '}
                    {t(`status.${interview.status}` as 'status.SCHEDULED')}
                  </p>
                  <p className="mt-1 text-xs text-fg-muted">
                    {t('panel', { names: interview.panelistNames.join(', ') })}
                  </p>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-2">
                  {interview.aggregate && interview.aggregate.submitted > 0 && (
                    <span className="text-xs text-fg-muted">
                      {t('aggregate', {
                        score: interview.aggregate.score ?? 0,
                        recommendation: t(
                          `recommendation.${interview.aggregate.recommendation ?? 'NO'}` as 'recommendation.YES',
                        ),
                        submitted: interview.aggregate.submitted,
                        expected: interview.aggregate.expected,
                      })}
                    </span>
                  )}
                  {interview.awaitingMine && (
                    <Can permission="interview.scorecard.submit">
                      <Button
                        type="button"
                        onClick={() => setScoring(scoring === interview.id ? null : interview.id)}
                      >
                        {t('fileScorecard')}
                      </Button>
                    </Can>
                  )}
                  <Can permission="interview.interview.update">
                    <select
                      className={`${INPUT} w-36`}
                      aria-label={t('setStatus')}
                      value={interview.status}
                      onChange={(event) =>
                        void send(`interviews/${interview.id}/status`, 'POST', { status: event.target.value })
                      }
                    >
                      <option value="SCHEDULED">{t('status.SCHEDULED')}</option>
                      <option value="COMPLETED">{t('status.COMPLETED')}</option>
                      <option value="NO_SHOW">{t('status.NO_SHOW')}</option>
                      <option value="CANCELLED">{t('status.CANCELLED')}</option>
                    </select>
                  </Can>
                </div>
              </div>

              {scoring === interview.id && (
                <ScorecardForm
                  onCancel={() => setScoring(null)}
                  onSubmit={async (values) => {
                    if (await send(`interviews/${interview.id}/scorecard`, 'POST', values)) setScoring(null);
                  }}
                />
              )}

              {interview.scorecards.length > 0 && (
                <ul className="mt-4 space-y-2 border-t border-border pt-3">
                  {interview.scorecards.map((card) => (
                    <li key={card.id} className="text-sm">
                      <p className="text-fg">
                        {card.panelistName ?? '—'} ·{' '}
                        {t(`recommendation.${card.recommendation}` as 'recommendation.YES')}
                        {card.score !== null && ` · ${card.score}/5`}
                      </p>
                      <ul className="mt-1 flex flex-wrap gap-2 text-xs text-fg-muted">
                        {card.ratings.map((rating) => (
                          <li
                            key={rating.competency}
                            className="rounded-full border border-border px-2 py-0.5"
                          >
                            {rating.competency}: {rating.score}
                            {rating.weight !== 1 && ` (×${rating.weight})`}
                          </li>
                        ))}
                      </ul>
                      {card.notes && <p className="mt-1 text-xs text-fg-muted">{card.notes}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ScheduleForm({
  members,
  onCancel,
  onSubmit,
}: {
  members: { id: string; name: string }[];
  onCancel: () => void;
  onSubmit: (values: Record<string, unknown>) => Promise<void>;
}) {
  const t = useTranslations('interviews');
  const [panel, setPanel] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  return (
    <form
      className="mb-6 space-y-4 rounded-lg border border-border bg-surface p-4"
      aria-label={t('schedule')}
      action={async (form) => {
        setSaving(true);
        await onSubmit({
          candidateId: text(form, 'candidateId'),
          round: Number(text(form, 'round') || 1),
          kind: text(form, 'kind') || 'technical',
          mode: text(form, 'mode') || 'ONLINE',
          scheduledAt: new Date(text(form, 'scheduledAt')).toISOString(),
          durationMinutes: Number(text(form, 'duration') || 45),
          meetingUrl: text(form, 'meetingUrl') || null,
          panelistIds: panel,
        });
        setSaving(false);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="iv-candidate" className="block text-sm font-medium text-fg">
            {t('candidate')}
          </label>
          <select id="iv-candidate" name="candidateId" required className={INPUT} defaultValue="">
            <option value="" disabled>
              {t('choosePerson')}
            </option>
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="iv-kind" className="block text-sm font-medium text-fg">
            {t('kind')}
          </label>
          <input id="iv-kind" name="kind" defaultValue="technical" maxLength={60} className={INPUT} />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <div className="space-y-1.5">
          <label htmlFor="iv-round" className="block text-sm font-medium text-fg">
            {t('roundLabel')}
          </label>
          <input
            id="iv-round"
            name="round"
            type="number"
            min={1}
            max={20}
            defaultValue={1}
            className={INPUT}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="iv-mode" className="block text-sm font-medium text-fg">
            {t('modeLabel')}
          </label>
          <select id="iv-mode" name="mode" className={INPUT} defaultValue="ONLINE">
            {MODES.map((mode) => (
              <option key={mode} value={mode}>
                {t(`mode.${mode}` as 'mode.ONLINE')}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="iv-at" className="block text-sm font-medium text-fg">
            {t('when')}
          </label>
          <input id="iv-at" name="scheduledAt" type="datetime-local" required className={INPUT} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="iv-duration" className="block text-sm font-medium text-fg">
            {t('duration')}
          </label>
          <input
            id="iv-duration"
            name="duration"
            type="number"
            min={5}
            max={480}
            defaultValue={45}
            className={INPUT}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="iv-url" className="block text-sm font-medium text-fg">
          {t('meetingUrl')}
        </label>
        <input id="iv-url" name="meetingUrl" type="url" className={INPUT} />
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-fg">{t('panelLabel')}</legend>
        <div className="flex max-h-40 flex-wrap gap-3 overflow-y-auto">
          {members.map((member) => (
            <label key={member.id} className="flex items-center gap-1.5 text-sm text-fg">
              <input
                type="checkbox"
                className="size-4 rounded border-border"
                checked={panel.includes(member.id)}
                onChange={(event) =>
                  setPanel((current) =>
                    event.target.checked ? [...current, member.id] : current.filter((id) => id !== member.id),
                  )
                }
              />
              {member.name}
            </label>
          ))}
        </div>
        <p className="text-xs text-fg-muted">{t('panelNote')}</p>
      </fieldset>

      <div className="flex gap-2">
        <Button type="submit" disabled={saving || panel.length === 0}>
          {saving ? t('saving') : t('schedule')}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}

/**
 * One panellist's card. Competencies are typed rather than picked from a list: institutes name
 * what they are assessing, and a fixed list would be this product deciding what matters in an
 * interview it is not sitting in.
 */
function ScorecardForm({
  onCancel,
  onSubmit,
}: {
  onCancel: () => void;
  onSubmit: (values: Record<string, unknown>) => Promise<void>;
}) {
  const t = useTranslations('interviews');
  const [lines, setLines] = useState([{ competency: '', weight: 1, score: 3 }]);
  const [saving, setSaving] = useState(false);

  return (
    <form
      className="mt-4 space-y-4 rounded-lg border border-border p-4"
      aria-label={t('fileScorecard')}
      action={async (form) => {
        setSaving(true);
        await onSubmit({
          recommendation: text(form, 'recommendation'),
          notes: text(form, 'notes') || null,
          ratings: lines
            .filter((line) => line.competency.trim() !== '')
            .map((line) => ({ competency: line.competency.trim(), weight: line.weight, score: line.score })),
        });
        setSaving(false);
      }}
    >
      <ul className="space-y-2">
        {lines.map((line, index) => (
          <li key={index} className="grid gap-2 sm:grid-cols-[1fr_5rem_5rem]">
            <div className="space-y-1.5">
              <label htmlFor={`sc-name-${index}`} className="block text-xs font-medium text-fg">
                {t('competency')}
              </label>
              <input
                id={`sc-name-${index}`}
                className={INPUT}
                value={line.competency}
                onChange={(event) =>
                  setLines((current) =>
                    current.map((l, i) => (i === index ? { ...l, competency: event.target.value } : l)),
                  )
                }
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`sc-score-${index}`} className="block text-xs font-medium text-fg">
                {t('score')}
              </label>
              <input
                id={`sc-score-${index}`}
                type="number"
                min={1}
                max={5}
                className={INPUT}
                value={line.score}
                onChange={(event) =>
                  setLines((current) =>
                    current.map((l, i) => (i === index ? { ...l, score: Number(event.target.value) } : l)),
                  )
                }
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`sc-weight-${index}`} className="block text-xs font-medium text-fg">
                {t('weight')}
              </label>
              <input
                id={`sc-weight-${index}`}
                type="number"
                min={1}
                max={10}
                className={INPUT}
                value={line.weight}
                onChange={(event) =>
                  setLines((current) =>
                    current.map((l, i) => (i === index ? { ...l, weight: Number(event.target.value) } : l)),
                  )
                }
              />
            </div>
          </li>
        ))}
      </ul>

      <Button
        type="button"
        variant="ghost"
        onClick={() => setLines((current) => [...current, { competency: '', weight: 1, score: 3 }])}
      >
        {t('addCompetency')}
      </Button>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="sc-recommendation" className="block text-sm font-medium text-fg">
            {t('recommendationLabel')}
          </label>
          <select id="sc-recommendation" name="recommendation" className={INPUT} defaultValue="YES">
            {RECOMMENDATIONS.map((value) => (
              <option key={value} value={value}>
                {t(`recommendation.${value}` as 'recommendation.YES')}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="sc-notes" className="block text-sm font-medium text-fg">
            {t('notes')}
          </label>
          <input id="sc-notes" name="notes" maxLength={4000} className={INPUT} />
        </div>
      </div>

      <p className="text-xs text-fg-muted">{t('scoreNote')}</p>

      <div className="flex gap-2">
        <Button type="submit" disabled={saving || lines.every((line) => line.competency.trim() === '')}>
          {saving ? t('saving') : t('submitScorecard')}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}
