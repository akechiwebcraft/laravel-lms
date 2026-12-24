'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { GuardianLinkList } from '@akechi/contracts';
import { Button, controlClass, useCan } from '@akechi/ui';
import { problemMessage } from '../../../../../lib/problem';
import { useRefresh } from '../../../../../lib/use-refresh';

const inputClass = controlClass('md');

/**
 * Who is recorded as this learner's parent or guardian (FR-IDN-13).
 *
 * This panel is the *whole* of a parent's access. Adding a row here is what lets that account
 * read this learner's courses and marks, and removing it ends that access on the next request —
 * which is why the confirm step names the person losing it rather than saying "are you sure".
 *
 * The guardian is picked from people who are already members of the institute. There is no
 * invite-by-email shortcut: a guardian needs an account before they can be given a child's
 * records, and inviting them is `/admin/invitations`, where the act is visible for what it is.
 */
export function MemberGuardians({
  learnerId,
  learnerName,
  guardians,
  candidates,
}: {
  learnerId: string;
  learnerName: string;
  guardians: GuardianLinkList;
  candidates: { id: string; name: string; email: string }[];
}) {
  const t = useTranslations('guardians');
  const { refresh, refreshing } = useRefresh();
  const { can } = useCan();

  const [guardianId, setGuardianId] = useState('');
  const [relationship, setRelationship] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const mayManage = can('identity.guardian.manage');
  const linkedIds = new Set(guardians.items.map((item) => item.guardianId));
  const selectable = candidates.filter((person) => !linkedIds.has(person.id));

  async function send(path: string, init: RequestInit, key: string) {
    setBusy(key);
    setError(null);
    try {
      const res = await fetch(path, init);
      if (!res.ok) throw new Error(await problemMessage(res));
      setGuardianId('');
      setRelationship('');
      setConfirming(null);
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('error'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="guardians-heading" className="rounded-lg border border-border bg-surface p-4">
      <h2 id="guardians-heading" className="text-sm font-semibold text-fg">
        {t('title')}
      </h2>
      <p className="mt-1 text-sm text-fg-muted">{t('subtitle', { name: learnerName })}</p>

      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger-text">
          {error}
        </p>
      ) : null}

      {guardians.items.length === 0 ? (
        <p className="mt-3 text-sm text-fg-muted">{t('none')}</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {guardians.items.map((link) => (
            <li key={link.id} className="rounded-md border border-border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-fg">{link.guardianName}</p>
                  <p className="mt-1 text-sm text-fg-muted">
                    {link.relationship ?? t('noRelationship')} · {link.guardianEmail}
                  </p>
                </div>
                {mayManage ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setConfirming(confirming === link.id ? null : link.id)}
                  >
                    {t('unlink')}
                  </Button>
                ) : null}
              </div>
              {confirming === link.id ? (
                <div className="mt-3 border-t border-border pt-3">
                  <p className="text-sm text-fg">
                    {t('confirmUnlink', { guardian: link.guardianName, learner: learnerName })}
                  </p>
                  <div className="mt-2 flex gap-2">
                    <Button
                      size="sm"
                      variant="danger"
                      loading={busy === link.id || refreshing}
                      onClick={() => void send(`/api/guardians/${link.id}`, { method: 'DELETE' }, link.id)}
                    >
                      {t('confirmUnlinkAction')}
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setConfirming(null)}>
                      {t('cancel')}
                    </Button>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {mayManage ? (
        <form
          className="mt-4 border-t border-border pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!guardianId) return;
            void send(
              `/api/users/${learnerId}/guardians`,
              {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                  guardianUserId: guardianId,
                  relationship: relationship.trim() || null,
                }),
              },
              'create',
            );
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="guardian-person" className="mb-1 block text-sm font-medium text-fg">
                {t('person')}
              </label>
              <select
                id="guardian-person"
                className={inputClass}
                value={guardianId}
                onChange={(event) => setGuardianId(event.target.value)}
                required
              >
                <option value="">{t('choosePerson')}</option>
                {selectable.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name} ({person.email})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="guardian-relationship" className="mb-1 block text-sm font-medium text-fg">
                {t('relationship')}
              </label>
              <input
                id="guardian-relationship"
                className={inputClass}
                value={relationship}
                onChange={(event) => setRelationship(event.target.value)}
                placeholder={t('relationshipPlaceholder')}
                maxLength={80}
              />
            </div>
          </div>
          <Button
            type="submit"
            size="sm"
            className="mt-3"
            loading={busy === 'create' || refreshing}
            disabled={!guardianId}
          >
            {t('link')}
          </Button>
        </form>
      ) : null}
    </section>
  );
}
