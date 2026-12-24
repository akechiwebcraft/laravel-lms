'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import type { Route } from 'next';
import { useTranslations } from 'next-intl';
import type {
  AssessmentDetail,
  AssessmentSection,
  AssessmentQuestion,
  FillSectionResult,
  QuestionList,
  ScoringPolicy,
} from '@akechi/contracts';
import { publishBlockers } from '@akechi/contracts';
import {
  Button,
  Can,
  controlClass,
  Dialog,
  EmptyState,
  Field,
  Input,
  Select,
  useConfirm,
  usePrompt,
} from '@akechi/ui';
import { Icon } from '../../../../components/ui/icon';
import { problemMessage } from '../../../../lib/problem';
import { StatusBadge } from '../assessments-client';
import { useFormErrors } from '../../../../lib/use-form-errors';
import { useRefresh } from '../../../../lib/use-refresh';

/**
 * The paper editor: rules, sections, the questions on each, and the batches it is set for.
 *
 * **A published paper is frozen**, and this page says so once rather than disabling controls
 * silently — the rules become read-only text, the section controls disappear, and the two things
 * that still move (the closing time and the targeting) stay live, which is exactly what the API
 * allows. `publishBlockers` is the *shared* precondition, so the reason the publish button is
 * disabled is the sentence the API would have refused with.
 *
 * Reordering is by up/down buttons, not drag-and-drop: this has to work from a keyboard and on a
 * phone, and a paper's question order is worth more than the gesture would buy.
 */
export function PaperClient({
  paper,
  banks,
  batches,
}: {
  paper: AssessmentDetail;
  banks: { id: string; name: string }[];
  batches: { id: string; name: string }[];
}) {
  const t = useTranslations('assessments');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const { refresh, refreshing } = useRefresh();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editable = paper.status === 'DRAFT';
  const blockers = publishBlockers(paper);

  const send = useCallback(
    async (path: string, method: string, body?: unknown) => {
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(`/api/assess/${path}`, {
          method,
          headers: { 'content-type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (!res.ok) throw new Error(await problemMessage(res));
        refresh();
        return true;
      } catch (err) {
        setError(err instanceof Error && err.message ? err.message : tc('error'));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [refresh, tc],
  );

  return (
    <section aria-labelledby="paper-heading" className="mx-auto w-full max-w-3xl">
      <Link
        href="/assessments"
        className="mb-4 inline-flex items-center gap-1 rounded text-sm text-fg-muted hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <Icon name="ChevronDown" size={14} className="rotate-90" aria-hidden />
        {t('backToList')}
      </Link>

      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 id="paper-heading" className="text-xl font-semibold text-fg">
            {paper.title}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            {paper.courseTitle ?? t('unknownCourse')} · {t(`type.${paper.type}`)}
          </p>
          <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-muted">
            <span>{t('summary.questions', { count: paper.questionCount })}</span>
            <span>{t('summary.marks', { marks: paper.totalMarks })}</span>
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* Marking only exists once people have sat the paper, so the link appears with it. */}
          {paper.status !== 'DRAFT' ? (
            <Can permission="assess.attempt.evaluate">
              <Link
                href={`/assessments/${paper.id}/marking` as Route}
                className="inline-flex h-10 items-center rounded-md border border-border px-3 text-sm font-medium text-fg hover:border-brand hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                {t('marking')}
              </Link>
            </Can>
          ) : null}
          {/* The register is the same "once people have sat it" condition, but a different job
              and a different key: reading who sat it, not awarding anything. */}
          {paper.status !== 'DRAFT' ? (
            <Can permission="assess.attempt.view">
              <Link
                href={`/assessments/${paper.id}/attempts` as Route}
                className="inline-flex h-10 items-center rounded-md border border-border px-3 text-sm font-medium text-fg hover:border-brand hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                {t('register')}
              </Link>
            </Can>
          ) : null}
          {/* Item analytics need sittings to describe, so the same condition again — under
              `assess.result.view`, because these numbers are the results read down the columns. */}
          {paper.status !== 'DRAFT' ? (
            <Can permission="assess.result.view">
              <Link
                href={`/assessments/${paper.id}/analysis` as Route}
                className="inline-flex h-10 items-center rounded-md border border-border px-3 text-sm font-medium text-fg hover:border-brand hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                {t('itemAnalysis')}
              </Link>
            </Can>
          ) : null}
          <StatusBadge status={paper.status} />
          <Can permission="assess.assessment.publish">
            {paper.status === 'DRAFT' ? (
              <Button
                loading={busy || refreshing}
                disabled={blockers.length > 0}
                title={blockers[0]}
                onClick={() => void send(`assessments/${paper.id}/publish`, 'POST')}
              >
                {t('publish')}
              </Button>
            ) : null}
            {paper.status === 'PUBLISHED' ? (
              <Button
                variant="secondary"
                loading={busy || refreshing}
                onClick={() => {
                  void (async () => {
                    const ok = await confirm({
                      title: t('close.title', { title: paper.title }),
                      description: t('close.confirm'),
                      confirmLabel: t('close.action'),
                      cancelLabel: tc('cancel'),
                      tone: 'danger',
                    });
                    if (ok) await send(`assessments/${paper.id}/close`, 'POST');
                  })();
                }}
              >
                {t('close.action')}
              </Button>
            ) : null}
          </Can>
        </div>
      </header>

      {error ? (
        <p role="alert" className="mb-4 rounded-md border border-danger/40 p-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {!editable ? (
        <p className="mb-4 rounded-md border border-border bg-surface p-3 text-sm text-fg-muted">
          {t('frozen')}
        </p>
      ) : null}

      {blockers.length > 0 && editable ? (
        <p className="mb-4 text-sm text-fg-muted">{t('publishBlocked', { reason: blockers.join('; ') })}</p>
      ) : null}

      <RulesPanel paper={paper} editable={editable} send={send} busy={busy} />

      <SectionsPanel paper={paper} editable={editable} banks={banks} send={send} busy={busy} />

      <TargetsPanel paper={paper} batches={batches} send={send} busy={busy} />
    </section>
  );
}

type Send = (path: string, method: string, body?: unknown) => Promise<boolean>;

const inputClass = controlClass('md');

/** `2026-08-01T09:00:00.000Z` → the value a `datetime-local` input wants, in the viewer's zone. */
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function fromLocalInput(value: string): string | null {
  return value ? new Date(value).toISOString() : null;
}

function RulesPanel({
  paper,
  editable,
  send,
  busy,
}: {
  paper: AssessmentDetail;
  editable: boolean;
  send: Send;
  busy: boolean;
}) {
  const t = useTranslations('assessments');
  const tc = useTranslations('common');
  const [form, setForm] = useState({
    timeLimitMinutes: paper.timeLimitMinutes?.toString() ?? '',
    attemptsAllowed: paper.attemptsAllowed?.toString() ?? '',
    scoringPolicy: paper.scoringPolicy,
    negativeMarking: paper.negativeMarking,
    passPercent: paper.passPercent?.toString() ?? '',
    shuffleQuestions: paper.shuffleQuestions,
    shuffleOptions: paper.shuffleOptions,
    navigationLocked: paper.navigationLocked,
    opensAt: toLocalInput(paper.opensAt),
    closesAt: toLocalInput(paper.closesAt),
    accessCode: paper.accessCode ?? '',
  });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    // A frozen paper sends only what it is allowed to send — the API refuses the rest by name,
    // and a refusal the author could not have avoided is a bug, not a safeguard.
    const body = editable
      ? {
          timeLimitMinutes: form.timeLimitMinutes ? Number(form.timeLimitMinutes) : null,
          attemptsAllowed: form.attemptsAllowed ? Number(form.attemptsAllowed) : null,
          scoringPolicy: form.scoringPolicy,
          negativeMarking: form.negativeMarking,
          passPercent: form.passPercent ? Number(form.passPercent) : null,
          shuffleQuestions: form.shuffleQuestions,
          shuffleOptions: form.shuffleOptions,
          navigationLocked: form.navigationLocked,
          opensAt: fromLocalInput(form.opensAt),
          closesAt: fromLocalInput(form.closesAt),
          accessCode: form.accessCode.trim() || null,
        }
      : // A published paper still takes these two: neither changes what was asked, and a code
        // that could not be set on the morning of the exam would never be used.
        { closesAt: fromLocalInput(form.closesAt), accessCode: form.accessCode.trim() || null };
    await send(`assessments/${paper.id}`, 'PATCH', body);
  }

  const checkbox = (key: 'negativeMarking' | 'shuffleQuestions' | 'shuffleOptions' | 'navigationLocked') => (
    <label className="flex items-center gap-2 text-sm text-fg">
      <input
        type="checkbox"
        checked={form[key]}
        disabled={!editable}
        onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.checked }))}
        className="h-4 w-4 rounded border-border text-brand focus:ring-brand"
      />
      {t(`rules.${key}`)}
    </label>
  );

  return (
    <section aria-labelledby="rules-heading" className="mb-6 rounded-lg border border-border bg-surface p-4">
      <h2 id="rules-heading" className="mb-3 text-sm font-semibold text-fg">
        {t('rules.heading')}
      </h2>
      <form onSubmit={(e) => void save(e)} className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="rule-time" className="block text-sm font-medium text-fg">
            {t('rules.timeLimit')}
          </label>
          <input
            id="rule-time"
            type="number"
            min={1}
            max={1440}
            inputMode="numeric"
            placeholder={t('rules.untimed')}
            value={form.timeLimitMinutes}
            disabled={!editable}
            onChange={(e) => setForm((prev) => ({ ...prev, timeLimitMinutes: e.target.value }))}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="rule-attempts" className="block text-sm font-medium text-fg">
            {t('rules.attempts')}
          </label>
          <input
            id="rule-attempts"
            type="number"
            min={1}
            max={100}
            inputMode="numeric"
            placeholder={t('rules.unlimited')}
            value={form.attemptsAllowed}
            disabled={!editable}
            onChange={(e) => setForm((prev) => ({ ...prev, attemptsAllowed: e.target.value }))}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="rule-scoring" className="block text-sm font-medium text-fg">
            {t('rules.scoringPolicy')}
          </label>
          <select
            id="rule-scoring"
            value={form.scoringPolicy}
            disabled={!editable}
            onChange={(e) => setForm((prev) => ({ ...prev, scoringPolicy: e.target.value as ScoringPolicy }))}
            className={inputClass}
          >
            {(['BEST', 'LAST', 'AVERAGE'] as ScoringPolicy[]).map((policy) => (
              <option key={policy} value={policy}>
                {t(`scoring.${policy}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="rule-pass" className="block text-sm font-medium text-fg">
            {t('rules.passPercent')}
          </label>
          <input
            id="rule-pass"
            type="number"
            min={0}
            max={100}
            inputMode="numeric"
            placeholder={t('rules.noPassMark')}
            value={form.passPercent}
            disabled={!editable}
            onChange={(e) => setForm((prev) => ({ ...prev, passPercent: e.target.value }))}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="rule-opens" className="block text-sm font-medium text-fg">
            {t('rules.opensAt')}
          </label>
          <input
            id="rule-opens"
            type="datetime-local"
            value={form.opensAt}
            disabled={!editable}
            onChange={(e) => setForm((prev) => ({ ...prev, opensAt: e.target.value }))}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="rule-closes" className="block text-sm font-medium text-fg">
            {t('rules.closesAt')}
          </label>
          <input
            id="rule-closes"
            type="datetime-local"
            value={form.closesAt}
            onChange={(e) => setForm((prev) => ({ ...prev, closesAt: e.target.value }))}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <label htmlFor="rule-access-code" className="block text-sm font-medium text-fg">
            {t('rules.accessCode')}
          </label>
          <input
            id="rule-access-code"
            type="text"
            autoComplete="off"
            maxLength={64}
            placeholder={t('rules.accessCodeNone')}
            value={form.accessCode}
            onChange={(e) => setForm((prev) => ({ ...prev, accessCode: e.target.value }))}
            className={inputClass}
          />
          {/* Shown in the clear on purpose: whoever invigilates has to read it out. */}
          <p className="text-caption text-fg-muted">{t('rules.accessCodeHint')}</p>
        </div>
        <div className="space-y-2 sm:col-span-2">
          {checkbox('negativeMarking')}
          {checkbox('shuffleQuestions')}
          {checkbox('shuffleOptions')}
          {checkbox('navigationLocked')}
        </div>
        <Can permission="assess.assessment.update">
          <div className="sm:col-span-2 sm:justify-self-end">
            <Button type="submit" loading={busy}>
              {tc('save')}
            </Button>
          </div>
        </Can>
      </form>
    </section>
  );
}

function SectionsPanel({
  paper,
  editable,
  banks,
  send,
  busy,
}: {
  paper: AssessmentDetail;
  editable: boolean;
  banks: { id: string; name: string }[];
  send: Send;
  busy: boolean;
}) {
  const t = useTranslations('assessments');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const prompt = usePrompt();
  const [adding, setAdding] = useState(false);
  const [picking, setPicking] = useState<AssessmentSection | null>(null);
  const [filling, setFilling] = useState<AssessmentSection | null>(null);

  async function addSection() {
    const title = await prompt({
      title: t('sections.add'),
      label: t('sections.namePrompt'),
      hint: t('sections.nameHint'),
      confirmLabel: t('sections.add'),
      cancelLabel: tc('cancel'),
    });
    if (!title) return;
    setAdding(true);
    await send(`assessments/${paper.id}/sections`, 'POST', { title });
    setAdding(false);
  }

  return (
    <section aria-labelledby="sections-heading" className="mb-6">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="sections-heading" className="text-sm font-semibold text-fg">
          {t('sections.heading')}
        </h2>
        {editable ? (
          <Can permission="assess.assessment.update">
            <Button size="sm" variant="secondary" loading={adding} onClick={() => void addSection()}>
              <Icon name="Plus" size={16} />
              {t('sections.add')}
            </Button>
          </Can>
        ) : null}
      </div>

      {paper.sections.length === 0 ? (
        <EmptyState
          title={t('sections.empty.title')}
          description={t('sections.empty.body')}
          action={{ label: t('sections.add'), onClick: () => void addSection() }}
        />
      ) : (
        <ul className="space-y-4">
          {paper.sections.map((section) => (
            <li key={section.id} className="rounded-lg border border-border bg-surface p-4">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-fg">{section.title}</h3>
                  <p className="mt-1 text-xs text-fg-muted">
                    {t('summary.questions', { count: section.questions.length })} ·{' '}
                    {t('summary.marks', { marks: section.totalMarks })}
                    {section.timeLimitMinutes
                      ? ` · ${t('summary.minutes', { minutes: section.timeLimitMinutes })}`
                      : ''}
                  </p>
                </div>
                {editable ? (
                  <Can permission="assess.assessment.update">
                    <div className="flex items-center gap-1">
                      <Button size="sm" variant="secondary" onClick={() => setPicking(section)}>
                        {t('questions.add')}
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setFilling(section)}>
                        {t('blueprint.action')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`${t('sections.delete')}: ${section.title}`}
                        loading={busy}
                        onClick={() => {
                          void (async () => {
                            const ok = await confirm({
                              title: t('sections.deleteConfirm', { title: section.title }),
                              description: t('sections.deleteBody', {
                                count: section.questions.length,
                              }),
                              confirmLabel: t('sections.delete'),
                              cancelLabel: tc('cancel'),
                              tone: 'danger',
                            });
                            if (ok) await send(`assessment-sections/${section.id}`, 'DELETE');
                          })();
                        }}
                      >
                        <Icon name="Trash2" size={16} />
                      </Button>
                    </div>
                  </Can>
                ) : null}
              </div>

              {section.questions.length === 0 ? (
                <p className="text-sm text-fg-muted">{t('questions.empty')}</p>
              ) : (
                <ol className="space-y-2">
                  {section.questions.map((question, index) => (
                    <li
                      key={question.id}
                      className="flex items-start gap-3 rounded-md border border-border p-3"
                    >
                      <span className="mt-0.5 text-xs font-medium text-fg-muted">{index + 1}.</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-fg">{question.stem}</p>
                        <p className="mt-1 text-xs text-fg-muted">
                          {question.type} · {t('summary.marks', { marks: question.marks })}
                          {question.marksOverride !== null ? ` · ${t('questions.overridden')}` : ''}
                        </p>
                      </div>
                      {editable ? (
                        <Can permission="assess.assessment.update">
                          <div className="flex shrink-0 items-center gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={t('questions.moveUp')}
                              disabled={index === 0 || busy}
                              onClick={() =>
                                void send(`assessment-sections/${section.id}/questions/reorder`, 'POST', {
                                  orderedIds: swap(
                                    section.questions.map((q) => q.id),
                                    index,
                                    index - 1,
                                  ),
                                })
                              }
                            >
                              <Icon name="ChevronDown" size={16} className="rotate-180" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={t('questions.moveDown')}
                              disabled={index === section.questions.length - 1 || busy}
                              onClick={() =>
                                void send(`assessment-sections/${section.id}/questions/reorder`, 'POST', {
                                  orderedIds: swap(
                                    section.questions.map((q) => q.id),
                                    index,
                                    index + 1,
                                  ),
                                })
                              }
                            >
                              <Icon name="ChevronDown" size={16} />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={t('questions.remove')}
                              loading={busy}
                              onClick={() => void send(`paper-questions/${question.id}`, 'DELETE')}
                            >
                              <Icon name="X" size={16} />
                            </Button>
                          </div>
                        </Can>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
            </li>
          ))}
        </ul>
      )}

      {picking ? (
        <PickQuestionDialog
          section={picking}
          banks={banks}
          onClose={() => setPicking(null)}
          onPicked={async (questionId) => {
            const ok = await send(`assessment-sections/${picking.id}/questions`, 'POST', { questionId });
            if (ok) setPicking(null);
          }}
        />
      ) : null}

      {filling ? <BlueprintDialog section={filling} banks={banks} onClose={() => setFilling(null)} /> : null}
    </section>
  );
}

/**
 * Fill a section from a blueprint (FR-ASM-5): "ten medium algebra questions".
 *
 * It does not use `send` because the answer matters — the API reports how many it could actually
 * find, and "you asked for 10, the bank holds 6, here are the 6" is the whole reason this is not
 * a fire-and-refresh button. The page reloads once the author has read that.
 */
function BlueprintDialog({
  section,
  banks,
  onClose,
}: {
  section: AssessmentSection;
  banks: { id: string; name: string }[];
  onClose: () => void;
}) {
  const t = useTranslations('assessments');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [form, setForm] = useState({ bankId: '', tags: '', difficulty: '', type: '', count: '10' });
  const [result, setResult] = useState<FillSectionResult | null>(null);
  const { message: error, fieldError, capture, fail, reset } = useFormErrors();
  const [loading, setLoading] = useState(false);

  async function draw(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    reset();
    try {
      const res = await fetch(`/api/assess/assessment-sections/${section.id}/fill`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          bankId: form.bankId || null,
          tags: form.tags
            .split(',')
            .map((tag) => tag.trim())
            .filter(Boolean),
          difficulty: form.difficulty || null,
          type: form.type || null,
          count: Number(form.count),
        }),
      });
      if (!res.ok) {
        await capture(res);
        return;
      }
      const body = (await res.json()) as { data: FillSectionResult };
      setResult(body.data);
      refresh();
    } catch {
      fail(t('blueprint.failed'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('blueprint.title', { section: section.title })}
      description={t('blueprint.hint')}
      closeLabel={tc('close')}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {tc('close')}
          </Button>
          <Button type="submit" form="blueprint-form" loading={loading || refreshing}>
            {t('blueprint.action')}
          </Button>
        </>
      }
    >
      <form id="blueprint-form" onSubmit={(e) => void draw(e)} className="grid gap-3 sm:grid-cols-2">
        <Field label={t('questions.bank')} error={fieldError('bankId')}>
          <Select
            value={form.bankId}
            onChange={(e) => setForm((prev) => ({ ...prev, bankId: e.target.value }))}
          >
            <option value="">{t('blueprint.anyBank')}</option>
            {banks.map((bank) => (
              <option key={bank.id} value={bank.id}>
                {bank.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('blueprint.count')} error={fieldError('count')}>
          <Input
            type="number"
            min={1}
            max={50}
            inputMode="numeric"
            value={form.count}
            onChange={(e) => setForm((prev) => ({ ...prev, count: e.target.value }))}
          />
        </Field>
        <Field label={t('blueprint.difficulty')} error={fieldError('difficulty')}>
          <Select
            value={form.difficulty}
            onChange={(e) => setForm((prev) => ({ ...prev, difficulty: e.target.value }))}
          >
            <option value="">{t('blueprint.any')}</option>
            {['EASY', 'MEDIUM', 'HARD'].map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('blueprint.type')} error={fieldError('type')}>
          <Select value={form.type} onChange={(e) => setForm((prev) => ({ ...prev, type: e.target.value }))}>
            <option value="">{t('blueprint.any')}</option>
            {['MCQ', 'MSQ', 'TRUE_FALSE', 'NUMERIC', 'SHORT_ANSWER', 'ESSAY'].map((kind) => (
              <option key={kind} value={kind}>
                {kind}
              </option>
            ))}
          </Select>
        </Field>
        <div className="sm:col-span-2">
          <Field label={t('blueprint.tags')} hint={t('blueprint.tagsHint')} error={fieldError('tags')}>
            <Input
              value={form.tags}
              onChange={(e) => setForm((prev) => ({ ...prev, tags: e.target.value }))}
              placeholder="algebra, quadratics"
            />
          </Field>
        </div>
      </form>

      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger-text">
          {error}
        </p>
      ) : null}

      {/*
        The outcome stays in the dialog rather than becoming a toast: a shortfall ("added 12 of
        the 20 you asked for; only 12 match") is a result you read and then act on by adjusting
        the filters right above it. A toast would take it away while you were still deciding.
      */}
      {result ? (
        <p role="status" className="mt-3 text-sm text-fg">
          {result.shortfall > 0
            ? t('blueprint.shortfall', {
                added: result.added,
                requested: result.requested,
                available: result.available,
              })
            : t('blueprint.added', { added: result.added })}
        </p>
      ) : null}
    </Dialog>
  );
}

function swap(ids: string[], from: number, to: number): string[] {
  const next = [...ids];
  const moved = next[from];
  const target = next[to];
  if (moved === undefined || target === undefined) return ids;
  next[from] = target;
  next[to] = moved;
  return next;
}

function PickQuestionDialog({
  section,
  banks,
  onClose,
  onPicked,
}: {
  section: AssessmentSection;
  banks: { id: string; name: string }[];
  onClose: () => void;
  onPicked: (questionId: string) => void | Promise<void>;
}) {
  const t = useTranslations('assessments');
  const tc = useTranslations('common');
  const [bankId, setBankId] = useState(banks[0]?.id ?? '');
  const [q, setQ] = useState('');
  // `total`, not just the rows. The search asks for 20 and the API answers with how many matched;
  // throwing that number away is how a bank of 500 returns 20 hits and looks like 20 matches.
  const [results, setResults] = useState<{ items: AssessmentQuestion[]; total: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const already = new Set(section.questions.map((question) => question.questionId));

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!bankId) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({ pageSize: '20', ...(q ? { q } : {}) });
      const res = await fetch(`/api/assess/question-banks/${bankId}/questions?${params.toString()}`);
      // The BFF passes the API's envelope through untouched, so the list is one level down.
      const body = res.ok ? ((await res.json()) as { data: QuestionList }) : null;
      setResults({ items: body?.data.items ?? [], total: body?.data.total ?? 0 });
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('questions.pickTitle')}
      closeLabel={tc('close')}
      footer={
        // Only Close. Picking a question is the row buttons' job, and this dialog stays open
        // across several picks on purpose — building a section is rarely one question.
        <Button type="button" variant="secondary" onClick={onClose}>
          {tc('close')}
        </Button>
      }
    >
      {banks.length === 0 ? (
        <p className="text-sm text-fg-muted">{t('questions.noBanks')}</p>
      ) : (
        <>
          <form onSubmit={(e) => void search(e)} className="mb-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <Select
              aria-label={t('questions.bank')}
              value={bankId}
              onChange={(e) => setBankId(e.target.value)}
            >
              {banks.map((bank) => (
                <option key={bank.id} value={bank.id}>
                  {bank.name}
                </option>
              ))}
            </Select>
            <Input
              type="search"
              aria-label={t('questions.search')}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Button type="submit" variant="secondary" loading={loading}>
              {t('questions.search')}
            </Button>
          </form>

          {/*
            The results announce themselves. Searching replaces this list without moving focus, so
            without a live region a screen-reader user pressing Search is told nothing at all —
            not the count, not that there were none.
          */}
          <div role="status" aria-live="polite">
            {results === null ? (
              <p className="text-sm text-fg-muted">{t('questions.searchHint')}</p>
            ) : results.items.length === 0 ? (
              <p className="text-sm text-fg-muted">{t('questions.noResults')}</p>
            ) : (
              <>
                {/*
                  This picker is a dialog, so it cannot page: the URL belongs to the paper behind
                  it, and paging one would navigate away from a half-built section. What it can do
                  is stop pretending — the search returns the first 20 matches, and an author
                  looking for a question that came 21st was previously told, in effect, that it did
                  not exist. Naming the number and asking for a narrower search is the honest
                  version of the same twenty rows.
                */}
                {results.total > results.items.length ? (
                  <p className="mb-2 text-xs text-fg-muted">
                    {t('questions.truncated', { shown: results.items.length, total: results.total })}
                  </p>
                ) : null}
                <ul className="space-y-2">
                  {results.items.map((question) => (
                    <li
                      key={question.id}
                      className="flex items-start gap-3 rounded-md border border-border p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-fg">{question.stem}</p>
                        <p className="mt-1 text-xs text-fg-muted">
                          {question.type} · {t('summary.marks', { marks: question.marks })}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={already.has(question.id)}
                        onClick={() => void onPicked(question.id)}
                      >
                        {already.has(question.id) ? t('questions.alreadyOn') : t('questions.addThis')}
                      </Button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </>
      )}
    </Dialog>
  );
}

function TargetsPanel({
  paper,
  batches,
  send,
  busy,
}: {
  paper: AssessmentDetail;
  batches: { id: string; name: string }[];
  send: Send;
  busy: boolean;
}) {
  const t = useTranslations('assessments');
  const tc = useTranslations('common');
  const [selected, setSelected] = useState<string[]>(paper.targetBatchIds);
  const closed = paper.status === 'CLOSED';

  return (
    <section
      aria-labelledby="targets-heading"
      className="mb-10 rounded-lg border border-border bg-surface p-4"
    >
      <h2 id="targets-heading" className="text-sm font-semibold text-fg">
        {t('targets.heading')}
      </h2>
      <p className="mt-1 text-sm text-fg-muted">{t('targets.help')}</p>

      {batches.length === 0 ? (
        <p className="mt-3 text-sm text-fg-muted">{t('targets.none')}</p>
      ) : (
        <>
          <ul className="mt-3 space-y-2">
            {batches.map((batch) => (
              <li key={batch.id}>
                <label className="flex items-center gap-2 text-sm text-fg">
                  <input
                    type="checkbox"
                    checked={selected.includes(batch.id)}
                    disabled={closed}
                    onChange={(e) =>
                      setSelected((prev) =>
                        e.target.checked ? [...prev, batch.id] : prev.filter((id) => id !== batch.id),
                      )
                    }
                    className="h-4 w-4 rounded border-border text-brand focus:ring-brand"
                  />
                  {batch.name}
                </label>
              </li>
            ))}
          </ul>
          {!closed ? (
            <Can permission="assess.assessment.update">
              <div className="mt-3 flex justify-end">
                <Button
                  variant="secondary"
                  loading={busy}
                  onClick={() => void send(`assessments/${paper.id}/targets`, 'PUT', { batchIds: selected })}
                >
                  {tc('save')}
                </Button>
              </div>
            </Can>
          ) : null}
        </>
      )}
    </section>
  );
}
