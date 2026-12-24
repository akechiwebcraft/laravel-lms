import { getTranslations } from 'next-intl/server';
import { Skeleton } from '@akechi/ui';

/** Auth pages are a single centered card, so the card is what the skeleton draws. */
export default async function AuthLoading() {
  const t = await getTranslations('common');
  return (
    <div aria-busy="true" className="space-y-5">
      <span role="status" aria-live="polite" className="sr-only">
        {t('loading')}
      </span>
      <Skeleton className="mx-auto h-8 w-40" />
      <div className="space-y-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-11 w-full" />
      </div>
      <Skeleton className="h-11 w-full" />
    </div>
  );
}
