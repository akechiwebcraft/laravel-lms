import { getTranslations } from 'next-intl/server';
import { PageSkeleton } from '../../../../../components/page-skeleton';

/** Shape-accurate placeholder for this route — see components/page-skeleton.tsx. */
export default async function Loading() {
  const t = await getTranslations('common');
  return <PageSkeleton label={t('loading')} variant="detail" />;
}
