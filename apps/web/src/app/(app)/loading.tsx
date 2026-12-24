import { getTranslations } from 'next-intl/server';
import { PageSkeleton } from '../../components/page-skeleton';

/**
 * One loading boundary for every signed-in page.
 *
 * Placed on the route group rather than per-route on purpose: the sidebar and topbar live in
 * `(app)/layout.tsx` and are preserved across navigation, so only the main content area
 * swaps to this skeleton. A per-page copy would be 60-odd identical files that drift.
 *
 * A page with a genuinely different shape can still add its own `loading.tsx`; the nearest
 * boundary wins.
 */
export default async function AppLoading() {
  const t = await getTranslations('common');
  return <PageSkeleton label={t('loading')} />;
}
