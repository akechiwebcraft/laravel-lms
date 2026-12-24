import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { ROLE_TEMPLATES } from '@akechi/authz';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { InvitationsClient } from './invitations-client';

/**
 * Invitations (C2's admin half).
 *
 * The redemption side shipped first — an accept page for a link nobody could send. This is the
 * other end: invite by email and role, see what is outstanding, withdraw one.
 *
 * The role list comes from the tenant's own roles when they can be read, falling back to the
 * template keys: `roleKey` is matched against the tenant's roles at *acceptance* time, so
 * offering a key no role uses would create an invitation that grants nothing.
 */
export default async function InvitationsPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('invitations');

  try {
    const [invitations, roles] = await Promise.all([
      apiClient.listInvitations(session.accessToken),
      apiClient.listRoles(session.accessToken).catch(() => []),
    ]);

    const roleOptions =
      roles.length > 0
        ? roles.filter((r) => !r.deletedAt).map((r) => ({ key: r.key, name: r.name }))
        : ROLE_TEMPLATES.map((tpl) => ({ key: tpl.key, name: tpl.name }));

    return <InvitationsClient initial={invitations} roles={roleOptions} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess')} description={t('noAccessHint')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
