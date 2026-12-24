import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { AuditClient } from './audit-client';

/**
 * The audit log (E4's missing frontend).
 *
 * The service has hash-chained every mutation since Phase 1 and nothing rendered it, which is
 * the least useful place for an audit trail to be. Filters are URL-driven so a filtered view
 * is linkable — an auditor's "look at this" is a URL, not a sequence of clicks.
 *
 * The chain verification runs on load and is shown as a banner. It is deliberately prominent
 * when it fails: a broken chain means a row was altered or deleted underneath the application,
 * and that is not a detail to bury behind a button.
 */
export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ entityType?: string; actorId?: string; entityId?: string }>;
}) {
  const session = await readSession();
  if (!session) return null;

  const { entityType, actorId, entityId } = await searchParams;
  const t = await getTranslations('audit');

  try {
    const [page, verification] = await Promise.all([
      apiClient.listAuditLogs(session.accessToken, { entityType, actorId, entityId, limit: 50 }),
      // Verification walks the whole tenant chain, so a failure here must not take the page
      // down with it — the log itself is still worth reading.
      apiClient.verifyAuditChain(session.accessToken).catch(() => null),
    ]);

    return (
      <AuditClient
        initial={page}
        verification={verification}
        filters={{ entityType: entityType ?? '', actorId: actorId ?? '', entityId: entityId ?? '' }}
      />
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess')} description={t('noAccessHint')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
