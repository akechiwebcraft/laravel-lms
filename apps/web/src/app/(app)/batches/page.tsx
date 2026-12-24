import { getTranslations } from 'next-intl/server';
import { EmptyState } from '@akechi/ui';

/**
 * Batches (E8.2) exist and work — but per course, on the course page, because a batch is a
 * section *of* a course and every operation on one needs that context.
 *
 * So this is not a `ModuleStub`: nothing here is unbuilt. It is a signpost, which is the honest
 * answer for a nav entry that promises a cross-course view the product does not have yet. When a
 * tenant-wide timetable lands (P3, alongside live classes) this page becomes it.
 */
export default async function BatchesPage() {
  const t = await getTranslations('batchesIndex');

  return (
    <div className="mx-auto w-full max-w-2xl">
      <EmptyState
        title={t('title')}
        description={t('description')}
        action={{ label: t('goToCourses'), href: '/admin/courses' }}
        secondaryAction={{ label: t('goToLearn'), href: '/learn' }}
      />
    </div>
  );
}
