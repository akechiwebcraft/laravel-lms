import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import type { DeliveryStatus } from '@akechi/contracts';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { DeliveriesClient } from './deliveries-client';

const STATUSES: DeliveryStatus[] = ['PENDING', 'SENT', 'FAILED'];

/**
 * Admin email delivery log (E11.6) — the operator's window over the transactional
 * outbox: what went out, what is queued, what failed and why, with a retry on
 * failures. Server component: first page fetched with the session token; the API
 * enforces `notification.delivery.view`, so a non-admin sees the honest 403 state.
 */
export default async function DeliveriesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('deliveryLog');
  const raw = (await searchParams).status;
  const status = STATUSES.includes(raw as DeliveryStatus) ? (raw as DeliveryStatus) : undefined;

  try {
    const page = await apiClient.listNotificationDeliveries(session.accessToken, { status });
    return <DeliveriesClient initial={page} status={status ?? 'all'} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess')} description={t('noAccessHint')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
