import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { navigation } from '../../../config/navigation';
import { AdminIndexLinks } from './admin-index-links';

/**
 * The administration index.
 *
 * The nav's "Administration" parent has always been a link, and there was never a page behind
 * it — a 404 for anyone who clicked the group header instead of expanding it. It lists the
 * same children the sidebar does, from the same registry, filtered by the same permissions, so
 * the two can never disagree about what exists.
 */
export default async function AdminIndexPage() {
  const t = await getTranslations();
  const adminSection = navigation.find((section) => section.key === 'admin');
  const children = adminSection?.items.find((item) => item.key === 'admin')?.children ?? [];

  return (
    <section aria-labelledby="admin-index-heading" className="mx-auto w-full max-w-2xl">
      <header className="mb-6">
        <h1 id="admin-index-heading" className="text-xl font-semibold text-fg">
          {t('nav.admin')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('admin.indexSubtitle')}</p>
      </header>

      <AdminIndexLinks
        items={children.map((child) => ({
          key: child.key,
          href: child.href,
          label: t(child.labelKey as 'admin.users'),
          permission: child.permission,
        }))}
      />

      <p className="mt-6 text-sm text-fg-muted">
        <Link href="/settings" className="text-brand-600 hover:underline">
          {t('admin.ownAccountLink')}
        </Link>
      </p>
    </section>
  );
}
