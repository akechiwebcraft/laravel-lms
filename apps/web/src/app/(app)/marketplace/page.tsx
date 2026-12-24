import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { MarketplaceClient } from './marketplace-client';

/**
 * The course marketplace (E28).
 *
 * Listings come from every institute; the copy requests are this one's own. Both are read here so
 * a reader can see, on one screen, what is on offer and what they have already asked for — which
 * is the question somebody has the moment after they press the button.
 */
export default async function MarketplacePage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('marketplace');

  try {
    const [listings, imports, courses] = await Promise.all([
      apiClient.marketplaceListings(session.accessToken),
      apiClient.marketplaceImports(session.accessToken).catch(() => ({ items: [] })),
      apiClient
        .listCourses(session.accessToken, { status: 'PUBLISHED', page: 1, pageSize: 100 })
        .catch(() => ({ items: [] })),
    ]);
    return <MarketplaceClient listings={listings.items} imports={imports.items} courses={courses.items} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
