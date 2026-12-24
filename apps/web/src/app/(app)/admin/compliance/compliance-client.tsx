'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import type { DsrExport, DsrRequest, LegalHold, RetentionPolicy, RetentionSubject } from '@akechi/contracts';
import { RETENTION_SUBJECTS } from '@akechi/contracts';
import { Button, controlClass, EmptyState, useCan } from '@akechi/ui';
import { problemMessage } from '../../../../lib/problem';
import { useRefresh } from '../../../../lib/use-refresh';

const inputClass = controlClass('md');

/**
 * Retention, legal holds and data-subject requests (E4).
 *
 * The screen is arranged in the order the rules apply, because that ordering is the feature:
 * holds first (they beat everything), then retention (which refuses under a hold), then requests
 * (whose erasure also refuses under a hold). Reading top to bottom is meant to explain why an
 * action was refused without anyone having to read the API.
 *
 * Every destructive control states its consequence rather than asking "are you sure?".
 */
export function ComplianceClient({
  policies,
  holds,
  requests,
}: {
  policies: RetentionPolicy[];
  holds: LegalHold[];
  requests: DsrRequest[];
}) {
  const t = useTranslations('compliance');
  const format = useFormatter();
  const { refresh } = useRefresh();
  const { can } = useCan();

  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [exported, setExported] = useState<DsrExport | null>(null);

  const mayManage = can('audit.compliance.manage');

  async function send(path: string, init: RequestInit, key: string): Promise<unknown> {
    setBusy(key);
    setError(null);
    setNote(null);
    try {
      const res = await fetch(`/api/compliance/${path}`, init);
      if (!res.ok) throw new Error(await problemMessage(res));
      const text = await res.text();
      const parsed = text ? (JSON.parse(text) as { data?: unknown }) : null;
      refresh();
      return parsed?.data ?? parsed;
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
      return null;
    } finally {
      setBusy(null);
    }
  }

  const json = (body: unknown): RequestInit => ({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  /**
   * Run retention and report the real number, including zero.
   *
   * A named function rather than an inline async handler: `no-misused-promises` rejects passing a
   * promise-returning function straight to `onClick`, and rightly — a rejection there would be
   * unhandled. "Done" with no count is also how a retention job gets believed without ever having
   * deleted anything, which is why the total is stated rather than implied.
   */
  async function applyRetention() {
    const result = (await send('retention/apply', json({}), 'apply')) as {
      applied?: { subject: string; deleted: number }[];
    } | null;
    if (result?.applied) {
      const total = result.applied.reduce((n, r) => n + r.deleted, 0);
      setNote(t('applyResult', { count: total }));
    }
  }

  /** The subject-access document, fetched for review. Named for the same reason as above. */
  async function buildExport(requestId: string) {
    const doc = (await send(
      `dsr/${requestId}/export`,
      { method: 'GET' },
      `export:${requestId}`,
    )) as DsrExport | null;
    if (doc) setExported(doc);
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8">
      <header>
        <h1 className="text-xl font-semibold text-fg">{t('title')}</h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
      </header>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {note && (
        <p role="status" className="text-sm text-fg">
          {note}
        </p>
      )}

      {/* ---- Legal holds, first: they override the two sections below. ---- */}
      <section aria-labelledby="holds-heading" className="rounded-lg border border-border bg-surface p-4">
        <h2 id="holds-heading" className="text-sm font-semibold text-fg">
          {t('holdsTitle')}
        </h2>
        <p className="mt-1 text-sm text-fg-muted">{t('holdsSubtitle')}</p>

        {holds.length === 0 ? (
          <p className="mt-3 text-sm text-fg-muted">{t('holdsNone')}</p>
        ) : (
          <ul data-testid="hold-list" className="mt-3 space-y-2">
            {holds.map((h) => (
              <li key={h.id} className="rounded-md border border-border p-3 text-sm">
                <p className="font-medium text-fg">
                  {h.entityType ? t('holdScoped', { type: h.entityType }) : t('holdTenantWide')}
                </p>
                <p className="mt-0.5 text-fg-muted">{h.reason}</p>
                <p className="mt-0.5 text-xs text-fg-muted">
                  {t('placedOn', { date: format.dateTime(new Date(h.placedAt), { dateStyle: 'medium' }) })}
                </p>
                {mayManage && (
                  <ReleaseHoldForm
                    busy={busy === `release:${h.id}`}
                    onRelease={(releaseReason) =>
                      send(`holds/${h.id}/release`, json({ releaseReason }), `release:${h.id}`)
                    }
                  />
                )}
              </li>
            ))}
          </ul>
        )}

        {mayManage && (
          <PlaceHoldForm busy={busy === 'hold'} onPlace={(body) => send('holds', json(body), 'hold')} />
        )}
      </section>

      {/* ---- Retention ---- */}
      <section aria-labelledby="retention-heading" className="rounded-lg border border-border bg-surface p-4">
        <h2 id="retention-heading" className="text-sm font-semibold text-fg">
          {t('retentionTitle')}
        </h2>
        <p className="mt-1 text-sm text-fg-muted">{t('retentionSubtitle')}</p>

        <ul data-testid="retention-list" className="mt-3 space-y-2">
          {RETENTION_SUBJECTS.map((subject) => {
            const policy = policies.find((p) => p.subject === subject);
            return (
              <li key={subject} className="rounded-md border border-border p-3">
                <RetentionRow
                  subject={subject}
                  policy={policy ?? null}
                  editable={mayManage}
                  busy={busy === `retention:${subject}`}
                  onSave={(retainDays) =>
                    send('retention', json({ subject, retainDays }), `retention:${subject}`)
                  }
                  onRemove={() => send(`retention/${subject}`, { method: 'DELETE' }, `retention:${subject}`)}
                />
              </li>
            );
          })}
        </ul>

        {mayManage && (
          <div className="mt-3">
            <Button variant="secondary" disabled={busy === 'apply'} onClick={() => void applyRetention()}>
              {busy === 'apply' ? t('applying') : t('applyNow')}
            </Button>
            <p className="mt-1 text-xs text-fg-muted">{t('applyHint')}</p>
          </div>
        )}
      </section>

      {/* ---- Data-subject requests ---- */}
      <section aria-labelledby="dsr-heading" className="rounded-lg border border-border bg-surface p-4">
        <h2 id="dsr-heading" className="text-sm font-semibold text-fg">
          {t('dsrTitle')}
        </h2>
        <p className="mt-1 text-sm text-fg-muted">{t('dsrSubtitle')}</p>

        {requests.length === 0 ? (
          mayManage ? (
            // The CTA points at the form immediately below — `EmptyState` requires an action by
            // design, and the honest one here is "start the thing this page is for".
            <EmptyState
              title={t('dsrNoneTitle')}
              description={t('dsrNoneBody')}
              action={{
                label: t('raiseRequest'),
                onClick: () => document.getElementById('dsr-email')?.focus(),
              }}
            />
          ) : (
            // No form is rendered for a viewer, so an empty state with a call to action would be
            // offering something they cannot do.
            <p className="mt-3 text-sm text-fg-muted">{t('dsrNoneTitle')}</p>
          )
        ) : (
          <ul data-testid="dsr-list" className="mt-3 space-y-2">
            {requests.map((r) => (
              <li key={r.id} className="rounded-md border border-border p-3 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium text-fg">
                    {t(`kind_${r.kind}` as 'kind_ACCESS')} — {r.subjectEmail}
                  </p>
                  <span className="text-xs text-fg-muted">{t(`status_${r.status}` as 'status_PENDING')}</span>
                </div>
                <p className="mt-0.5 text-xs text-fg-muted">
                  {t('raisedOn', { date: format.dateTime(new Date(r.requestedAt), { dateStyle: 'medium' }) })}
                </p>
                {r.notes && <p className="mt-1 whitespace-pre-line text-fg-muted">{r.notes}</p>}

                {mayManage && r.status === 'PENDING' && (
                  <DecideForm
                    busy={busy === `decide:${r.id}`}
                    kind={r.kind}
                    onDecide={(approve, notes) =>
                      send(`dsr/${r.id}/decide`, json({ approve, notes }), `decide:${r.id}`)
                    }
                  />
                )}

                {mayManage && r.status === 'APPROVED' && r.kind === 'ACCESS' && (
                  <Button
                    className="mt-2"
                    variant="secondary"
                    disabled={busy === `export:${r.id}`}
                    onClick={() => void buildExport(r.id)}
                  >
                    {busy === `export:${r.id}` ? t('exporting') : t('buildExport')}
                  </Button>
                )}

                {mayManage && r.status === 'APPROVED' && r.kind === 'ERASURE' && (
                  <Button
                    className="mt-2"
                    variant="danger"
                    disabled={busy === `erase:${r.id}`}
                    onClick={() => void send(`dsr/${r.id}/erase`, json({}), `erase:${r.id}`)}
                  >
                    {busy === `erase:${r.id}` ? t('erasing') : t('eraseNow')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        {mayManage && (
          <RaiseRequestForm busy={busy === 'raise'} onRaise={(body) => send('dsr', json(body), 'raise')} />
        )}
      </section>

      {exported && <ExportView doc={exported} onClose={() => setExported(null)} />}
    </div>
  );
}

function RetentionRow({
  subject,
  policy,
  editable,
  busy,
  onSave,
  onRemove,
}: {
  subject: RetentionSubject;
  policy: RetentionPolicy | null;
  editable: boolean;
  busy: boolean;
  onSave: (retainDays: number) => Promise<unknown>;
  onRemove: () => Promise<unknown>;
}) {
  const t = useTranslations('compliance');
  const format = useFormatter();
  const [days, setDays] = useState(policy?.retainDays ?? 365);

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-fg">{t(`subject_${subject}` as 'subject_AUDIT_LOG')}</p>
        <span className="text-xs text-fg-muted">
          {policy ? t('keptForDays', { days: policy.retainDays }) : t('keptForever')}
        </span>
      </div>

      {/* "Configured" and "has actually deleted something" are different states, and a
          compliance screen that blurs them is worse than one that shows neither. */}
      <p className="mt-0.5 text-xs text-fg-muted">
        {policy?.lastRunAt
          ? t('lastRun', {
              date: format.dateTime(new Date(policy.lastRunAt), { dateStyle: 'medium' }),
              count: policy.lastDeletedCount ?? 0,
            })
          : policy
            ? t('neverRun')
            : t('noPolicy')}
      </p>

      {editable && (
        <form
          className="mt-2 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void onSave(days);
          }}
        >
          <div className="space-y-1">
            <label htmlFor={`days-${subject}`} className="block text-xs font-medium text-fg">
              {t('daysLabel')}
            </label>
            <input
              id={`days-${subject}`}
              type="number"
              min={1}
              max={3650}
              required
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className={`${inputClass} w-28`}
            />
          </div>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? t('saving') : t('save')}
          </Button>
          {policy && (
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void onRemove()}>
              {t('removePolicy')}
            </Button>
          )}
        </form>
      )}
    </div>
  );
}

function PlaceHoldForm({
  busy,
  onPlace,
}: {
  busy: boolean;
  onPlace: (body: { reason: string; entityType?: string; entityId?: string }) => Promise<unknown>;
}) {
  const t = useTranslations('compliance');
  const [reason, setReason] = useState('');
  const [entityType, setEntityType] = useState('');
  const [entityId, setEntityId] = useState('');

  return (
    <form
      className="mt-4 space-y-3 border-t border-border pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        void onPlace({
          reason,
          ...(entityType.trim() ? { entityType: entityType.trim() } : {}),
          ...(entityId.trim() ? { entityId: entityId.trim() } : {}),
        }).then(() => {
          setReason('');
          setEntityType('');
          setEntityId('');
        });
      }}
    >
      <div className="space-y-1.5">
        <label htmlFor="hold-reason" className="block text-sm font-medium text-fg">
          {t('holdReasonLabel')}
        </label>
        <input
          id="hold-reason"
          required
          minLength={10}
          maxLength={1000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className={inputClass}
        />
        <p className="text-xs text-fg-muted">{t('holdReasonHint')}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="hold-entity-type" className="block text-sm font-medium text-fg">
            {t('holdEntityTypeLabel')}
          </label>
          <input
            id="hold-entity-type"
            value={entityType}
            onChange={(e) => setEntityType(e.target.value)}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="hold-entity-id" className="block text-sm font-medium text-fg">
            {t('holdEntityIdLabel')}
          </label>
          <input
            id="hold-entity-id"
            value={entityId}
            onChange={(e) => setEntityId(e.target.value)}
            className={inputClass}
          />
        </div>
      </div>
      <p className="text-xs text-fg-muted">{t('holdScopeHint')}</p>
      <Button type="submit" disabled={busy}>
        {busy ? t('saving') : t('placeHold')}
      </Button>
    </form>
  );
}

function ReleaseHoldForm({
  busy,
  onRelease,
}: {
  busy: boolean;
  onRelease: (reason: string) => Promise<unknown>;
}) {
  const t = useTranslations('compliance');
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');

  if (!open) {
    return (
      <Button className="mt-2" size="sm" variant="secondary" onClick={() => setOpen(true)}>
        {t('releaseHold')}
      </Button>
    );
  }

  return (
    <form
      className="mt-2 flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void onRelease(reason).then(() => setOpen(false));
      }}
    >
      <div className="min-w-48 flex-1 space-y-1">
        <label htmlFor="release-reason" className="block text-xs font-medium text-fg">
          {t('releaseReasonLabel')}
        </label>
        <input
          id="release-reason"
          required
          minLength={10}
          maxLength={1000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className={inputClass}
        />
      </div>
      <Button type="submit" size="sm" disabled={busy}>
        {busy ? t('saving') : t('confirmRelease')}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
        {t('cancel')}
      </Button>
    </form>
  );
}

function RaiseRequestForm({
  busy,
  onRaise,
}: {
  busy: boolean;
  onRaise: (body: { kind: string; email: string; notes?: string }) => Promise<unknown>;
}) {
  const t = useTranslations('compliance');
  const [kind, setKind] = useState('ACCESS');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');

  return (
    <form
      className="mt-4 space-y-3 border-t border-border pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        void onRaise({ kind, email: email.trim(), ...(notes.trim() ? { notes: notes.trim() } : {}) }).then(
          () => {
            setEmail('');
            setNotes('');
          },
        );
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="dsr-kind" className="block text-sm font-medium text-fg">
            {t('dsrKindLabel')}
          </label>
          <select id="dsr-kind" value={kind} onChange={(e) => setKind(e.target.value)} className={inputClass}>
            <option value="ACCESS">{t('kind_ACCESS')}</option>
            <option value="ERASURE">{t('kind_ERASURE')}</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="dsr-email" className="block text-sm font-medium text-fg">
            {t('dsrEmailLabel')}
          </label>
          <input
            id="dsr-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputClass}
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="dsr-notes" className="block text-sm font-medium text-fg">
          {t('dsrNotesLabel')}
        </label>
        <input
          id="dsr-notes"
          maxLength={2000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className={inputClass}
        />
      </div>
      <Button type="submit" disabled={busy}>
        {busy ? t('saving') : t('raiseRequest')}
      </Button>
    </form>
  );
}

function DecideForm({
  busy,
  kind,
  onDecide,
}: {
  busy: boolean;
  kind: string;
  onDecide: (approve: boolean, notes: string) => Promise<unknown>;
}) {
  const t = useTranslations('compliance');
  const [notes, setNotes] = useState('');

  return (
    <div className="mt-2 space-y-2">
      <div className="space-y-1">
        <label htmlFor="decide-notes" className="block text-xs font-medium text-fg">
          {t('decideNotesLabel')}
        </label>
        <input
          id="decide-notes"
          minLength={3}
          maxLength={2000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className={inputClass}
        />
        <p className="text-xs text-fg-muted">{t('decideNotesHint')}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={busy || notes.trim().length < 3}
          onClick={() => void onDecide(true, notes)}
        >
          {/* Approving an erasure does not erase — that is a second, explicit step, because
              irreversible work must not be a side effect of a decision. */}
          {kind === 'ERASURE' ? t('approveErasure') : t('approve')}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={busy || notes.trim().length < 3}
          onClick={() => void onDecide(false, notes)}
        >
          {t('reject')}
        </Button>
      </div>
    </div>
  );
}

/**
 * The subject-access document, on screen for review before anyone sends it anywhere.
 *
 * `omitted` is rendered as prominently as the data. It is the part that lets whoever handles the
 * request answer "is this everything?" — and a document whose gaps are invisible is the one thing
 * a subject-access response cannot afford to be.
 */
function ExportView({ doc, onClose }: { doc: DsrExport; onClose: () => void }) {
  const t = useTranslations('compliance');

  return (
    <section aria-labelledby="export-heading" className="rounded-lg border border-brand bg-surface p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="export-heading" className="text-sm font-semibold text-fg">
          {t('exportTitle', { email: doc.subject.email })}
        </h2>
        <Button size="sm" variant="ghost" onClick={onClose}>
          {t('close')}
        </Button>
      </div>

      <dl className="mt-3 grid gap-1 text-sm">
        <Row label={t('exportName')} value={doc.subject.name} />
        <Row label={t('exportMemberships')} value={String(doc.memberships.length)} />
        <Row label={t('exportEnrollments')} value={String(doc.enrollments.length)} />
        <Row label={t('exportNotes')} value={String(doc.notes.length)} />
        <Row label={t('exportQuestions')} value={String(doc.questions.length)} />
      </dl>

      <h3 className="mt-4 text-sm font-semibold text-fg">{t('exportOmittedTitle')}</h3>
      <ul className="mt-1 space-y-2 text-sm">
        {doc.omitted.map((o) => (
          <li key={o.what}>
            <p className="font-medium text-fg">{o.what}</p>
            <p className="text-fg-muted">{o.reason}</p>
          </li>
        ))}
      </ul>

      <details className="mt-4">
        <summary className="cursor-pointer text-sm text-fg">{t('exportRaw')}</summary>
        <pre className="mt-2 max-h-80 overflow-auto rounded-md bg-surface-muted p-3 text-xs text-fg">
          {JSON.stringify(doc, null, 2)}
        </pre>
      </details>
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="text-fg">{value}</dd>
    </div>
  );
}
