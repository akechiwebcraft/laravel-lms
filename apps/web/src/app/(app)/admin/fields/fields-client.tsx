'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type {
  ApprovalRule,
  ApproverKind,
  CustomFieldDefinition,
  CustomFieldEntity,
  CustomFieldKind,
  Member,
} from '@akechi/contracts';
import { MAX_APPROVAL_STEPS } from '@akechi/contracts';
import { Button, Can, controlClass, EmptyState } from '@akechi/ui';
import { problemMessage } from '../../../../lib/problem';
import { useRefresh } from '../../../../lib/use-refresh';

const INPUT = controlClass('sm');

const ENTITIES: CustomFieldEntity[] = ['COURSE', 'LEAD', 'STAFF'];
const KINDS: CustomFieldKind[] = [
  'TEXT',
  'LONG_TEXT',
  'NUMBER',
  'BOOLEAN',
  'DATE',
  'SELECT',
  'MULTI_SELECT',
  'EMAIL',
  'URL',
];
const APPROVER_KINDS: ApproverKind[] = ['REPORTING_MANAGER', 'USER', 'PERMISSION'];

/**
 * Extra fields and approval chains (E27).
 *
 * Two things this screen says out loud rather than only enforcing. A field's **key cannot be
 * changed** once it exists, because renaming it would orphan every value stored under the old
 * one — so the key box disappears on edit rather than being disabled. And a chain **narrows**: the
 * note under the builder says a step can only route a decision to somebody who may already make
 * it, because an administrator configuring approvals is exactly the person who might otherwise
 * assume they are granting authority here.
 */
export function FieldsClient({
  fields,
  rules,
  members,
}: {
  fields: CustomFieldDefinition[];
  rules: ApprovalRule[];
  members: Member[];
}) {
  const t = useTranslations('fields');
  const { refresh, refreshing } = useRefresh();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [addingField, setAddingField] = useState(false);
  const [addingRule, setAddingRule] = useState(false);
  const [steps, setSteps] = useState<{ approverKind: ApproverKind; approverId: string; label: string }[]>([
    { approverKind: 'REPORTING_MANAGER', approverId: '', label: '' },
  ]);

  async function send(path: string, method: string, body?: unknown, fallback = t('actionError')) {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/platform/${path}`, {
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
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="fields-heading" className="mx-auto w-full max-w-4xl">
      <header className="mb-6">
        <h1 id="fields-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
      </header>

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger-text"
        >
          {error}
        </p>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-fg-muted">{t('list.title')}</h2>
        <Can permission="platform.fields.manage">
          <Button type="button" variant="secondary" onClick={() => setAddingField((open) => !open)}>
            {addingField ? t('cancel') : t('add')}
          </Button>
        </Can>
      </div>

      {addingField && (
        <form
          className="mb-6 space-y-3 rounded-lg border border-border bg-surface p-4"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const kind = text(form, 'kind') as CustomFieldKind;
            const options = text(form, 'options')
              .split(',')
              .map((value) => value.trim())
              .filter(Boolean)
              .map((value) => ({ value, label: value }));
            void send('platform/custom-fields', 'POST', {
              entity: text(form, 'entity'),
              key: text(form, 'key'),
              label: text(form, 'label'),
              kind,
              helpText: text(form, 'helpText') || null,
              required: form.get('required') === 'on',
              options: kind === 'SELECT' || kind === 'MULTI_SELECT' ? options : [],
            }).then((ok) => {
              if (ok) setAddingField(false);
            });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="field-entity" className="block text-sm font-medium text-fg">
                {t('form.entity')}
              </label>
              <select id="field-entity" name="entity" className={INPUT}>
                {ENTITIES.map((entity) => (
                  <option key={entity} value={entity}>
                    {t(`entity.${entity}` as 'entity.COURSE')}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="field-kind" className="block text-sm font-medium text-fg">
                {t('form.kind')}
              </label>
              <select id="field-kind" name="kind" className={INPUT}>
                {KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`kind.${kind}` as 'kind.TEXT')}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="field-label" className="block text-sm font-medium text-fg">
                {t('form.label')}
              </label>
              <input id="field-label" name="label" required maxLength={120} className={INPUT} />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="field-key" className="block text-sm font-medium text-fg">
                {t('form.key')}
              </label>
              <input id="field-key" name="key" required maxLength={40} className={INPUT} />
              <p className="text-xs text-fg-muted">{t('form.keyNote')}</p>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="field-help" className="block text-sm font-medium text-fg">
                {t('form.help')}
              </label>
              <input id="field-help" name="helpText" maxLength={300} className={INPUT} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="field-options" className="block text-sm font-medium text-fg">
                {t('form.options')}
              </label>
              <input id="field-options" name="options" className={INPUT} />
              <p className="text-xs text-fg-muted">{t('form.optionsNote')}</p>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-fg">
            <input type="checkbox" name="required" className="h-4 w-4 rounded border-border" />
            {t('form.required')}
          </label>
          <Button type="submit" disabled={busy || refreshing}>
            {t('form.save')}
          </Button>
        </form>
      )}

      {fields.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={{ label: t('add'), onClick: () => setAddingField(true) }}
        />
      ) : (
        <ul className="mb-10 space-y-2">
          {fields.map((field) => (
            <li
              key={field.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3"
            >
              <div className="min-w-0">
                <p className="font-medium text-fg">
                  {field.label}
                  {field.archived && ` · ${t('archived')}`}
                </p>
                <p className="text-xs text-fg-muted">
                  {t(`entity.${field.entity}` as 'entity.COURSE')} · {t(`kind.${field.kind}` as 'kind.TEXT')}{' '}
                  · <code>{field.key}</code>
                  {field.required && ` · ${t('requiredShort')}`}
                </p>
              </div>
              <Can permission="platform.fields.manage">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy || refreshing}
                  onClick={() =>
                    void send(`platform/custom-fields/${field.id}`, 'PUT', {
                      label: field.label,
                      helpText: field.helpText,
                      required: field.required,
                      options: field.options,
                      validation: field.validation,
                      position: field.position,
                      archived: !field.archived,
                    })
                  }
                >
                  {field.archived ? t('restore') : t('archive')}
                </Button>
              </Can>
            </li>
          ))}
        </ul>
      )}

      <Can permission="workflow.rule.view">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-fg-muted">{t('chains.title')}</h2>
          <Can permission="workflow.rule.manage">
            <Button type="button" variant="secondary" onClick={() => setAddingRule((open) => !open)}>
              {addingRule ? t('cancel') : t('chains.add')}
            </Button>
          </Can>
        </div>

        <p className="mb-4 text-sm text-fg-muted">{t('chains.narrowsNote')}</p>

        {addingRule && (
          <form
            className="mb-6 space-y-3 rounded-lg border border-border bg-surface p-4"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const minDays = Number(text(form, 'minDays'));
              void send('workflow/rules', 'POST', {
                subject: 'LEAVE_REQUEST',
                name: text(form, 'name'),
                condition: minDays > 0 ? { minHalfDays: minDays * 2 } : {},
                priority: Number(text(form, 'priority')) || 100,
                isActive: true,
                steps: steps
                  .filter((step) => step.label.trim().length > 0)
                  .map((step) => ({
                    approverKind: step.approverKind,
                    approverId: step.approverKind === 'USER' ? step.approverId || null : null,
                    label: step.label,
                  })),
              }).then((ok) => {
                if (ok) setAddingRule(false);
              });
            }}
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="rule-name" className="block text-sm font-medium text-fg">
                  {t('chains.name')}
                </label>
                <input id="rule-name" name="name" required maxLength={120} className={INPUT} />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="rule-days" className="block text-sm font-medium text-fg">
                  {t('chains.minDays')}
                </label>
                <input
                  id="rule-days"
                  name="minDays"
                  type="number"
                  min={0}
                  max={365}
                  defaultValue={0}
                  className={INPUT}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="rule-priority" className="block text-sm font-medium text-fg">
                  {t('chains.priority')}
                </label>
                <input
                  id="rule-priority"
                  name="priority"
                  type="number"
                  min={0}
                  max={999}
                  defaultValue={100}
                  className={INPUT}
                />
                <p className="text-xs text-fg-muted">{t('chains.priorityNote')}</p>
              </div>
            </div>

            <fieldset className="space-y-3">
              <legend className="text-sm font-medium text-fg">{t('chains.steps')}</legend>
              {steps.map((step, index) => (
                <div key={index} className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <label htmlFor={`step-kind-${index}`} className="block text-xs text-fg-muted">
                      {t('chains.stepKind', { n: index + 1 })}
                    </label>
                    <select
                      id={`step-kind-${index}`}
                      className={INPUT}
                      value={step.approverKind}
                      onChange={(event) =>
                        setSteps((current) =>
                          current.map((row, i) =>
                            i === index ? { ...row, approverKind: event.target.value as ApproverKind } : row,
                          ),
                        )
                      }
                    >
                      {APPROVER_KINDS.map((kind) => (
                        <option key={kind} value={kind}>
                          {t(`chains.approver.${kind}` as 'chains.approver.USER')}
                        </option>
                      ))}
                    </select>
                  </div>
                  {step.approverKind === 'USER' && (
                    <div className="space-y-1.5">
                      <label htmlFor={`step-user-${index}`} className="block text-xs text-fg-muted">
                        {t('chains.person')}
                      </label>
                      <select
                        id={`step-user-${index}`}
                        className={INPUT}
                        value={step.approverId}
                        onChange={(event) =>
                          setSteps((current) =>
                            current.map((row, i) =>
                              i === index ? { ...row, approverId: event.target.value } : row,
                            ),
                          )
                        }
                      >
                        <option value="">—</option>
                        {members.map((member) => (
                          <option key={member.id} value={member.id}>
                            {member.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <label htmlFor={`step-label-${index}`} className="block text-xs text-fg-muted">
                      {t('chains.stepLabel')}
                    </label>
                    <input
                      id={`step-label-${index}`}
                      className={INPUT}
                      value={step.label}
                      maxLength={80}
                      onChange={(event) =>
                        setSteps((current) =>
                          current.map((row, i) =>
                            i === index ? { ...row, label: event.target.value } : row,
                          ),
                        )
                      }
                    />
                  </div>
                </div>
              ))}
              {steps.length < MAX_APPROVAL_STEPS && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    setSteps((current) => [
                      ...current,
                      { approverKind: 'PERMISSION', approverId: '', label: '' },
                    ])
                  }
                >
                  {t('chains.addStep')}
                </Button>
              )}
            </fieldset>

            <Button type="submit" disabled={busy || refreshing}>
              {t('chains.save')}
            </Button>
          </form>
        )}

        {rules.length === 0 ? (
          <p className="text-sm text-fg-muted">{t('chains.none')}</p>
        ) : (
          <ul className="space-y-2">
            {rules.map((rule) => (
              <li key={rule.id} className="rounded-lg border border-border bg-surface p-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-medium text-fg">{rule.name}</p>
                    <p className="text-xs text-fg-muted">
                      {rule.condition.minHalfDays
                        ? t('chains.appliesOver', { days: Math.round(rule.condition.minHalfDays / 2) })
                        : t('chains.appliesAll')}
                      {' · '}
                      {t('chains.priorityIs', { priority: rule.priority })}
                      {!rule.isActive && ` · ${t('chains.off')}`}
                    </p>
                  </div>
                  <Can permission="workflow.rule.manage">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy || refreshing}
                      onClick={() => void send(`workflow/rules/${rule.id}`, 'DELETE')}
                    >
                      {t('chains.remove')}
                    </Button>
                  </Can>
                </div>
                <ol className="mt-2 space-y-1 text-sm text-fg-muted">
                  {rule.steps.map((step) => (
                    <li key={step.id}>
                      {step.position}. {step.label} —{' '}
                      {step.approverKind === 'USER'
                        ? (step.approverName ?? t('chains.approver.USER'))
                        : t(`chains.approver.${step.approverKind}` as 'chains.approver.PERMISSION')}
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ul>
        )}
      </Can>
    </section>
  );
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}
