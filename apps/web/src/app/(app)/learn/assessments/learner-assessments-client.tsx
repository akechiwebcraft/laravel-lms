'use client';

import { useState } from 'react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { Attempt, LearnerAssessment } from '@akechi/contracts';
import { Button, controlClass, EmptyState } from '@akechi/ui';
import { Icon } from '../../../../components/ui/icon';
import { problemMessage } from '../../../../lib/problem';

/**
 * The papers set for this learner. One row per paper: what it is worth, how long they get, how
 * many attempts they have left — and either a Start button, a Resume button, or the reason there
 * is neither, in the server's own words.
 */
export function LearnerAssessmentsClient({ items }: { items: LearnerAssessment[] }) {
  const t = useTranslations('myAssessments');
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [codes, setCodes] = useState<Record<string, string>>({});

  async function start(assessment: LearnerAssessment) {
    if (assessment.openAttemptId) {
      router.push(`/learn/attempts/${assessment.openAttemptId}` as Route);
      return;
    }
    setBusyId(assessment.id);
    setError(null);
    try {
      const code = codes[assessment.id]?.trim();
      const res = await fetch(`/api/assess/assessments/${assessment.id}/attempts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(code ? { accessCode: code } : {}),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      const created = (await res.json()) as { data: Attempt };
      router.push(`/learn/attempts/${created.data.id}` as Route);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('startFailed'));
      setBusyId(null);
    }
  }

  return (
    <section aria-labelledby="my-assessments-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6">
        <h1 id="my-assessments-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
      </header>

      {error ? (
        <p role="alert" className="mb-4 rounded-md border border-danger/40 p-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {items.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={{ label: t('empty.action'), href: '/learn' }}
        />
      ) : (
        <ul className="space-y-3">
          {items.map((assessment) => (
            <li key={assessment.id} className="rounded-lg border border-border bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-fg">{assessment.title}</h2>
                  <p className="mt-1 text-sm text-fg-muted">{assessment.courseTitle ?? ''}</p>
                  <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-muted">
                    <span>{t('questions', { count: assessment.questionCount })}</span>
                    <span>{t('marks', { marks: assessment.totalMarks })}</span>
                    <span>
                      {assessment.timeLimitMinutes
                        ? t('minutes', { minutes: assessment.timeLimitMinutes })
                        : t('untimed')}
                    </span>
                    <span>
                      {assessment.attemptsAllowed === null
                        ? t('attemptsUnlimited', { used: assessment.attemptsUsed })
                        : t('attemptsUsed', {
                            used: assessment.attemptsUsed,
                            allowed: assessment.attemptsAllowed,
                          })}
                    </span>
                  </p>
                  {assessment.blockedReason ? (
                    <p className="mt-2 text-xs text-fg-muted">{t(`blocked.${assessment.blockedReason}`)}</p>
                  ) : null}
                  {/* The invigilator's code (FR-ASM-7). Asked for here rather than after a failed
                      start, because "wrong code" is a poor way to discover one was needed. */}
                  {assessment.requiresAccessCode && assessment.canStart ? (
                    <div className="mt-3 max-w-xs space-y-1.5">
                      <label
                        htmlFor={`access-code-${assessment.id}`}
                        className="block text-xs font-medium text-fg"
                      >
                        {t('accessCodeLabel')}
                      </label>
                      <input
                        id={`access-code-${assessment.id}`}
                        value={codes[assessment.id] ?? ''}
                        onChange={(e) => setCodes({ ...codes, [assessment.id]: e.target.value })}
                        autoComplete="off"
                        className={controlClass('md', 'w-full')}
                      />
                      <p className="text-caption text-fg-muted">{t('accessCodeHint')}</p>
                    </div>
                  ) : null}
                </div>
                <Button
                  loading={busyId === assessment.id}
                  disabled={!assessment.canStart}
                  onClick={() => void start(assessment)}
                >
                  <Icon name="ClipboardCheck" size={16} />
                  {assessment.openAttemptId ? t('resume') : t('start')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
