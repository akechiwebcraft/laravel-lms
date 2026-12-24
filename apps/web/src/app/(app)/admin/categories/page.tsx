import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { CategoriesClient } from './categories-client';

/**
 * Category (taxonomy) management. Server component: reads the session and lists categories
 * through the API. Writes go back through /api/categories. Permission is enforced by the
 * API; a viewer without `course.category.view` sees the honest "no access" state.
 */
export default async function CategoriesPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('categories');

  try {
    const categories = await apiClient.listCategories(session.accessToken);
    return <CategoriesClient initial={categories} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return (
        <ErrorState
          title="You don't have access to categories"
          description="Ask an administrator for the “See course categories” permission."
        />
      );
    }
    return <ErrorState title={t('loadError')} />;
  }
}
