import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { WebhooksClient } from './webhooks-client';

/** Webhook endpoints and their delivery history (E23). */
export default async function WebhooksPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('webhooks');

  try {
    const [endpoints, deliveries] = await Promise.all([
      apiClient.webhookEndpoints(session.accessToken),
      apiClient.webhookDeliveries(session.accessToken),
    ]);
    return <WebhooksClient endpoints={endpoints.items} deliveries={deliveries.items} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
