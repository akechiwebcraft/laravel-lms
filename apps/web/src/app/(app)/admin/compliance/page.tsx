import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { ComplianceClient } from './compliance-client';

/**
 * Compliance (E4): retention policies, legal holds and data-subject requests.
 *
 * `audit.compliance.view` gates the page and `audit.compliance.manage` gates every control,
 * checked client-side with `useCan` the same way institute settings does it — one source of
 * truth, and the API is the real boundary regardless. A 403 on the read means the person should
 * not be here: the nav gates on the same key, so arriving without it means a typed URL.
 */
export default async function CompliancePage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('compliance');

  let policies;
  try {
    policies = await apiClient.listRetentionPolicies(session.accessToken);
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess')} description={t('noAccessHint')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }

  // Holds and requests share the `view` permission, so a failure here is a real fault rather
  // than a permission difference — an empty list would misreport it as "nothing to see".
  const [holds, requests] = await Promise.all([
    apiClient.listLegalHolds(session.accessToken),
    apiClient.listDsrRequests(session.accessToken),
  ]);

  return <ComplianceClient policies={policies} holds={holds} requests={requests} />;
}
