import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../../lib/server/api-client';
import { RoleEditor } from './role-editor';

/**
 * The role editor — E3's titled deliverable.
 *
 * Reads the role and the whole permission catalog server-side. Both are permissioned
 * separately (`authz.role.view`, `authz.permission.view`) and the page needs both: a matrix
 * of grants is meaningless without the list of things that can be granted, so a caller who
 * holds only one of the two gets the honest 403 rather than a half-rendered editor.
 */
export default async function RoleEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return null;

  const { id } = await params;
  const t = await getTranslations('roles');

  try {
    const [role, catalog, assignments] = await Promise.all([
      apiClient.getRole(session.accessToken, id),
      apiClient.listPermissions(session.accessToken),
      // Who holds it, so "this change affects 4 people" is a statement and not a guess.
      apiClient.listAssignments(session.accessToken, { roleId: id }).catch(() => []),
    ]);

    return <RoleEditor role={role} catalog={catalog} assignments={assignments} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess')} description={t('noAccessHint')} />;
    }
    if (err instanceof ApiError && err.status === 404) {
      return <ErrorState title={t('notFound')} description={t('notFoundHint')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
