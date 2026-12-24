import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { InstituteSettings } from './institute-settings';

/**
 * Institute settings (E1's missing frontend): the tenant record, white-label branding, custom
 * domains and branches. Twelve endpoints have been guarded and unreachable since Phase 1.
 *
 * Four separate permissions gate the four panels, so the page loads each independently and
 * omits what the caller cannot see. `tenant.tenant.view` is the one that must succeed — it is
 * the nav's own gate for this route, so a 403 there means the person should not be here at all.
 */
export default async function BrandingPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('institute');

  let tenant;
  try {
    tenant = await apiClient.getTenant(session.accessToken);
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess')} description={t('noAccessHint')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }

  const [settings, usage, branding, domains, branches] = await Promise.all([
    apiClient.getTenantSettings(session.accessToken).catch(() => null),
    apiClient.getTenantUsage(session.accessToken).catch(() => null),
    apiClient.getBranding(session.accessToken).catch(() => null),
    apiClient.listDomains(session.accessToken).catch(() => null),
    apiClient.listBranches(session.accessToken).catch(() => null),
  ]);

  return (
    <InstituteSettings
      tenant={tenant}
      settings={settings}
      usage={usage}
      branding={branding}
      domains={domains}
      branches={branches}
    />
  );
}
