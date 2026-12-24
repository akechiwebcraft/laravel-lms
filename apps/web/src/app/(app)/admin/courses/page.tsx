import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { CoursesClient } from './courses-client';

/**
 * Course management — the first Core-LMS surface.
 *
 * A server component: it reads the httpOnly session and lists courses through the API
 * with the bearer token (never exposed to the client). Middleware has already refreshed
 * the token, so the call here just works. Writes go back through the BFF routes under
 * /api/courses. Permission enforcement is server-side (the API guard); the nav only
 * shows this to holders of `course.course.view`, and a direct visit without it lands on
 * the honest "no access" state below rather than a broken page.
 */
export default async function CoursesPage({
  searchParams,
}: {
  searchParams: Promise<{ categoryId?: string; page?: string; create?: string }>;
}) {
  const session = await readSession();
  if (!session) return null; // (app) layout + middleware already redirect unauthenticated users

  const t = await getTranslations('courses');
  const { categoryId, page, create } = await searchParams;

  try {
    // `page` was pinned to 1 here with a page size of 50, which is not a large-institute number:
    // a school with 51 courses could not open the 51st from the admin console by any route.
    const data = await apiClient.listCourses(session.accessToken, {
      page: page ? Number(page) : 1,
      pageSize: 50,
      categoryId,
    });
    // Categories power the form select and the filter. A course viewer who lacks
    // course.category.view simply gets no category options — not an error.
    const categories = await apiClient.listCategories(session.accessToken).catch(() => []);
    return (
      <CoursesClient
        initial={data}
        categories={categories}
        activeCategoryId={categoryId ?? null}
        autoCreate={create === '1'}
      />
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return (
        <ErrorState
          title="You don't have access to courses"
          description="Ask an administrator for the “See courses” permission."
        />
      );
    }
    return <ErrorState title={t('loadError')} />;
  }
}
