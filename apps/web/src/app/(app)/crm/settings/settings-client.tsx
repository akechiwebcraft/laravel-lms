'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { AssignmentRuleList, LeadStageKind, Pipeline, PipelineList } from '@akechi/contracts';
import { MAX_PIPELINE_STAGES } from '@akechi/contracts';
import { Button, Can, controlClass } from '@akechi/ui';
import { LEAD_SOURCES } from '../sources';
import { problemMessage } from '../../../../lib/problem';
import { useRefresh } from '../../../../lib/use-refresh';

const INPUT = controlClass('sm');

interface DraftStage {
  id?: string;
  name: string;
  kind: LeadStageKind;
  probability: string;
  /** Live leads in this stage. A stage holding leads cannot be removed — the API refuses too. */
  leadCount: number;
}

const KINDS: LeadStageKind[] = ['OPEN', 'WON', 'LOST'];

export function CrmSettingsClient({
  pipelines,
  rules,
  members,
  courses,
}: {
  pipelines: PipelineList;
  rules: AssignmentRuleList | null;
  members: { id: string; name: string }[];
  courses: { id: string; title: string }[];
}) {
  const t = useTranslations('crm');

  return (
    <section aria-labelledby="crm-settings-heading" className="mx-auto w-full max-w-4xl">
      <p className="mb-2 text-sm">
        <Link href="/crm" className="text-fg-muted hover:underline">
          ← {t('title')}
        </Link>
      </p>

      <header className="mb-6">
        <h1 id="crm-settings-heading" className="text-xl font-semibold text-fg">
          {t('settings.title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('settings.subtitle')}</p>
      </header>

      {pipelines.items.map((pipeline) => (
        <PipelineEditor key={pipeline.id} pipeline={pipeline} />
      ))}
      <Can permission="crm.pipeline.manage">
        <PipelineEditor pipeline={null} />
      </Can>

      {rules ? <RulesPanel rules={rules} members={members} courses={courses} /> : null}
    </section>
  );
}

/**
 * Editing a pipeline whole: rename it and edit the ordered list of stages.
 *
 * Order is the list's order — moving a stage is a pair of arrow buttons, which work from a keyboard
 * and on a phone. The same reason the board has no drag-and-drop.
 */
function PipelineEditor({ pipeline }: { pipeline: Pipeline | null }) {
  const t = useTranslations('crm');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [name, setName] = useState(pipeline?.name ?? '');
  const [isDefault, setIsDefault] = useState(pipeline?.isDefault ?? false);
  const [stages, setStages] = useState<DraftStage[]>(
    pipeline
      ? pipeline.stages.map((stage) => ({
          id: stage.id,
          name: stage.name,
          kind: stage.kind,
          probability: stage.probability === null ? '' : String(stage.probability),
          leadCount: stage.leadCount,
        }))
      : [
          { name: 'New enquiry', kind: 'OPEN', probability: '10', leadCount: 0 },
          { name: 'Admitted', kind: 'WON', probability: '100', leadCount: 0 },
          { name: 'Not proceeding', kind: 'LOST', probability: '0', leadCount: 0 },
        ],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function patch(index: number, change: Partial<DraftStage>) {
    setStages((current) => current.map((stage, i) => (i === index ? { ...stage, ...change } : stage)));
  }

  function swap(index: number, delta: number) {
    setStages((current) => {
      const next = [...current];
      const target = index + delta;
      const a = next[index];
      const b = next[target];
      if (!a || !b) return current;
      next[index] = b;
      next[target] = a;
      return next;
    });
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(pipeline ? `/api/crm/pipelines/${pipeline.id}` : '/api/crm/pipelines', {
        method: pipeline ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name,
          isDefault,
          stages: stages.map((stage) => ({
            id: stage.id,
            name: stage.name,
            kind: stage.kind,
            probability: stage.probability === '' ? null : Number(stage.probability),
          })),
        }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  const noOpenStage = !stages.some((stage) => stage.kind === 'OPEN');

  return (
    <section className="mb-4 rounded-lg border border-border p-4">
      <h2 className="text-sm font-semibold text-fg">
        {pipeline ? t('settings.pipeline', { name: pipeline.name }) : t('settings.newPipeline')}
      </h2>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger-text">
          {error}
        </p>
      ) : null}
      {noOpenStage ? <p className="mt-2 text-sm text-warning-text">{t('settings.needsOpenStage')}</p> : null}

      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <label
            htmlFor={`pipeline-name-${pipeline?.id ?? 'new'}`}
            className="block text-sm font-medium text-fg"
          >
            {t('settings.name')}
          </label>
          <input
            id={`pipeline-name-${pipeline?.id ?? 'new'}`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={`${INPUT} w-64`}
          />
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm text-fg">
          <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
          {t('settings.isDefault')}
        </label>
      </div>

      <ul className="mt-3 space-y-2">
        {stages.map((stage, index) => (
          <li
            key={stage.id ?? `new-${index}`}
            className="flex flex-wrap items-end gap-2 rounded-md border border-border p-3"
          >
            <div className="space-y-1.5">
              <label
                htmlFor={`stage-name-${pipeline?.id ?? 'new'}-${index}`}
                className="block text-xs font-medium text-fg"
              >
                {t('settings.stageName')}
              </label>
              <input
                id={`stage-name-${pipeline?.id ?? 'new'}-${index}`}
                value={stage.name}
                onChange={(e) => patch(index, { name: e.target.value })}
                className={`${INPUT} w-48`}
              />
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor={`stage-kind-${pipeline?.id ?? 'new'}-${index}`}
                className="block text-xs font-medium text-fg"
              >
                {t('settings.stageKind')}
              </label>
              <select
                id={`stage-kind-${pipeline?.id ?? 'new'}-${index}`}
                value={stage.kind}
                onChange={(e) => patch(index, { kind: e.target.value as LeadStageKind })}
                className={`${INPUT} w-36`}
              >
                {KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`stageKind.${kind}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor={`stage-prob-${pipeline?.id ?? 'new'}-${index}`}
                className="block text-xs font-medium text-fg"
              >
                {t('settings.probability')}
              </label>
              <input
                id={`stage-prob-${pipeline?.id ?? 'new'}-${index}`}
                type="number"
                min={0}
                max={100}
                value={stage.probability}
                onChange={(e) => patch(index, { probability: e.target.value })}
                className={`${INPUT} w-24`}
              />
            </div>
            <div className="flex gap-1 pb-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={index === 0}
                onClick={() => swap(index, -1)}
                aria-label={t('settings.moveUp', { name: stage.name })}
              >
                ↑
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={index === stages.length - 1}
                onClick={() => swap(index, 1)}
                aria-label={t('settings.moveDown', { name: stage.name })}
              >
                ↓
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={stage.leadCount > 0 || stages.length === 1}
                onClick={() => setStages((current) => current.filter((_stage, i) => i !== index))}
                aria-label={t('settings.removeStage', { name: stage.name })}
              >
                ✕
              </Button>
            </div>
            {stage.leadCount > 0 ? (
              <p className="w-full text-xs text-fg-muted">
                {t('settings.holdsLeads', { count: stage.leadCount })}
              </p>
            ) : null}
          </li>
        ))}
      </ul>

      <Can permission="crm.pipeline.manage">
        <div className="mt-3 flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={stages.length >= MAX_PIPELINE_STAGES}
            onClick={() =>
              setStages((current) => [...current, { name: '', kind: 'OPEN', probability: '', leadCount: 0 }])
            }
          >
            {t('settings.addStage')}
          </Button>
          <Button
            type="button"
            size="sm"
            loading={busy || refreshing}
            disabled={!name || noOpenStage}
            onClick={() => void save()}
          >
            {tc('save')}
          </Button>
        </div>
      </Can>
    </section>
  );
}

/** Who a new enquiry goes to when nobody said (FR-CRM-2). */
function RulesPanel({
  rules,
  members,
  courses,
}: {
  rules: AssignmentRuleList;
  members: { id: string; name: string }[];
  courses: { id: string; title: string }[];
}) {
  const t = useTranslations('crm');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [priority, setPriority] = useState('0');
  const [courseId, setCourseId] = useState('');
  const [source, setSource] = useState('');
  const [assignees, setAssignees] = useState<string[]>([]);

  async function send(url: string, method: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-4 rounded-lg border border-border p-4">
      <h2 className="text-sm font-semibold text-fg">{t('rules.title')}</h2>
      <p className="mt-1 text-xs text-fg-muted">{t('rules.help')}</p>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger-text">
          {error}
        </p>
      ) : null}

      {rules.items.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {rules.items.map((rule) => (
            <li
              key={rule.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3"
            >
              <div className="text-sm text-fg">
                {rule.name}
                <span className="block text-xs text-fg-muted">
                  {t('rules.matches', {
                    course: rule.courseTitle ?? t('rules.anyCourse'),
                    source: rule.source ? t(`source.${rule.source}`) : t('rules.anySource'),
                  })}
                  {' · '}
                  {rule.assigneeNames.join(', ') || t('rules.noneLeft')}
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                loading={busy || refreshing}
                onClick={() => void send(`/api/crm/assignment-rules/${rule.id}`, 'DELETE')}
              >
                {tc('delete')}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-xs text-fg-muted">{t('rules.empty')}</p>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5">
          <label htmlFor="rule-name" className="block text-sm font-medium text-fg">
            {t('rules.name')}
          </label>
          <input id="rule-name" value={name} onChange={(e) => setName(e.target.value)} className={INPUT} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="rule-priority" className="block text-sm font-medium text-fg">
            {t('rules.priority')}
          </label>
          <input
            id="rule-priority"
            type="number"
            min={0}
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            className={INPUT}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="rule-course" className="block text-sm font-medium text-fg">
            {t('newForm.course')}
          </label>
          <select
            id="rule-course"
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
            className={INPUT}
          >
            <option value="">{t('rules.anyCourse')}</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.title}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="rule-source" className="block text-sm font-medium text-fg">
            {t('filter.source')}
          </label>
          <select
            id="rule-source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className={INPUT}
          >
            <option value="">{t('rules.anySource')}</option>
            {LEAD_SOURCES.map((option) => (
              <option key={option} value={option}>
                {t(`source.${option}`)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <fieldset className="mt-3">
        <legend className="text-sm font-medium text-fg">{t('rules.assignees')}</legend>
        <p className="mt-1 text-xs text-fg-muted">{t('rules.assigneesHelp')}</p>
        <div className="mt-2 flex flex-wrap gap-3">
          {members.map((member) => (
            <label key={member.id} className="flex items-center gap-2 text-sm text-fg">
              <input
                type="checkbox"
                checked={assignees.includes(member.id)}
                onChange={() =>
                  setAssignees((current) =>
                    current.includes(member.id)
                      ? current.filter((id) => id !== member.id)
                      : [...current, member.id],
                  )
                }
              />
              {member.name}
            </label>
          ))}
        </div>
      </fieldset>

      <Button
        type="button"
        size="sm"
        variant="secondary"
        className="mt-3"
        disabled={!name || assignees.length === 0}
        loading={busy || refreshing}
        onClick={() =>
          void send('/api/crm/assignment-rules', 'POST', {
            name,
            priority: Number(priority) || 0,
            courseId: courseId || null,
            source: source || null,
            assigneeIds: assignees,
            isActive: true,
          })
        }
      >
        {t('rules.add')}
      </Button>
    </section>
  );
}
