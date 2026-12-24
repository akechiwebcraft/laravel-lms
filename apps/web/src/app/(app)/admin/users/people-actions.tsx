'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { UserImportResult } from '@akechi/contracts';
import { Button, controlClass, useCan } from '@akechi/ui';
import { problemMessage } from '../../../../lib/problem';
import { useRefresh } from '../../../../lib/use-refresh';

const inputClass = controlClass('md');

/**
 * Adding people, importing a file, exporting the list (E2).
 *
 * Each control is gated on its own permission — `identity.user.create`, `.import`, `.export` —
 * because they are genuinely different acts and the catalog has always separated them. Export in
 * particular: a file of names and addresses leaving the system is not the same as reading them
 * on screen.
 *
 * Adding a person means **inviting** them. There is no field here for setting someone's password,
 * because the API has no such route: an admin-set password that nobody is forced to rotate is a
 * permanent shared secret, and a form offering one would be promising something the server would
 * refuse.
 */
export function PeopleActions({ roles }: { roles: { key: string; name: string }[] }) {
  const t = useTranslations('members');
  const { refresh } = useRefresh();
  const { can } = useCan();

  const [email, setEmail] = useState('');
  const [roleKey, setRoleKey] = useState(roles[0]?.key ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [report, setReport] = useState<UserImportResult | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const mayCreate = can('identity.user.create');
  const mayImport = can('identity.user.import');
  const mayExport = can('identity.user.export');

  if (!mayCreate && !mayImport && !mayExport) return null;

  async function invite() {
    setBusy('invite');
    setError(null);
    setNote(null);
    setReport(null);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), roleKey }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setNote(t('invitedNote', { email: email.trim() }));
      setEmail('');
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
    } finally {
      setBusy(null);
    }
  }

  async function importFile(file: File) {
    setBusy('import');
    setError(null);
    setNote(null);
    setReport(null);
    try {
      const form = new FormData();
      form.set('file', file);
      // No content-type header: the browser must set the multipart boundary itself.
      const res = await fetch('/api/users/import', { method: 'POST', body: form });
      if (!res.ok) throw new Error(await problemMessage(res));
      const body = (await res.json()) as { data?: UserImportResult } | UserImportResult;
      setReport('data' in body && body.data ? body.data : (body as UserImportResult));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('saveError'));
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  return (
    <div className="mt-4 space-y-3 rounded-lg border border-border bg-surface p-4">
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

      {mayCreate && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void invite();
          }}
        >
          <div className="min-w-48 flex-1 space-y-1">
            <label htmlFor="new-member-email" className="block text-sm font-medium text-fg">
              {t('addEmailLabel')}
            </label>
            <input
              id="new-member-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="new-member-role" className="block text-sm font-medium text-fg">
              {t('addRoleLabel')}
            </label>
            <select
              id="new-member-role"
              value={roleKey}
              onChange={(e) => setRoleKey(e.target.value)}
              className={inputClass}
            >
              {roles.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" disabled={busy === 'invite'}>
            {busy === 'invite' ? t('inviting') : t('addPerson')}
          </Button>
        </form>
      )}
      {mayCreate && <p className="text-xs text-fg-muted">{t('addHint')}</p>}

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        {mayImport && (
          <>
            <label
              htmlFor="import-file"
              className="inline-flex h-10 cursor-pointer items-center rounded-md border border-border bg-surface-muted px-4 text-sm font-medium text-fg hover:bg-surface"
            >
              {busy === 'import' ? t('importing') : t('importCsv')}
            </label>
            <input
              id="import-file"
              ref={fileInput}
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void importFile(file);
              }}
            />
          </>
        )}
        {mayExport && (
          // A plain link: the browser owns the download, so there is no blob held in memory and
          // no filename invented on this side of the wire.
          <a
            href="/api/users/export"
            className="inline-flex h-10 items-center rounded-md border border-border bg-surface-muted px-4 text-sm font-medium text-fg hover:bg-surface"
          >
            {t('exportCsv')}
          </a>
        )}
        {mayImport && <p className="text-xs text-fg-muted">{t('importHint')}</p>}
      </div>

      {report && <ImportReport report={report} />}
    </div>
  );
}

/**
 * The per-row outcome of an import.
 *
 * Shown in full rather than as a count, because "3 of 400 failed" without saying *which* three
 * leaves the operator to re-upload the file and guess. Rejections carry the API's own message, so
 * a seat-quota refusal reads as a seat-quota refusal.
 */
function ImportReport({ report }: { report: UserImportResult }) {
  const t = useTranslations('members');
  const failures = report.results.filter((r) => r.outcome !== 'invited');

  return (
    <div role="status" className="rounded-md border border-border p-3 text-sm" data-testid="import-report">
      <p className="font-medium text-fg">
        {t('importSummary', {
          invited: report.invited,
          skipped: report.skipped,
          rejected: report.rejected,
        })}
      </p>
      {failures.length > 0 && (
        <ul className="mt-2 space-y-1">
          {failures.map((r) => (
            <li
              key={`${r.line}-${r.email}`}
              className={r.outcome === 'rejected' ? 'text-danger' : 'text-fg-muted'}
            >
              {t('importRow', { line: r.line, email: r.email || '—', reason: r.reason ?? r.outcome })}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
