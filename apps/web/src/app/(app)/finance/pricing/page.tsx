import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { PricingClient } from './pricing-client';

/**
 * Pricing rules (FR-FIN-2): tax rates, coupon codes and per-learner awards.
 *
 * Separate from the ledger because these are the rules money is charged *by*, not money that has
 * changed hands. Reading them rides on `finance.invoice.create` (you cannot raise a bill without
 * seeing what you may charge); writing needs `finance.pricing.manage`, enforced by the API.
 */
export default async function PricingPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('pricing');

  try {
    const [taxRates, coupons, scholarships] = await Promise.all([
      apiClient.taxRates(session.accessToken),
      apiClient.coupons(session.accessToken),
      // A scholarship names a person, so it is behind the more sensitive invoice-view key. A
      // clerk who may raise bills but not read them gets the other two panels, not an error page.
      apiClient.scholarships(session.accessToken).catch(() => ({ items: [] })),
    ]);
    return (
      <PricingClient taxRates={taxRates.items} coupons={coupons.items} scholarships={scholarships.items} />
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
