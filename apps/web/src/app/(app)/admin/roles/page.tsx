import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { ROLE_TEMPLATES } from '@akechi/authz';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { RolesClient } from './roles-client';

/**
 * Roles (E3).
 *
 * The screen E3 was marked complete without: the service and its nineteen endpoints have
 * existed since Phase 1, so until now granular roles were real but only reachable with a
 * hand-written API call. Server component reads the tenant's roles with the session token;
 * the API enforces `authz.role.view`, so a role without it sees the honest 403 state rather
 * than an empty list that looks like "no roles exist".
 *
 * Templates come from `@akechi/authz` rather than the API: they are static configuration
 * compiled into the same package the guard uses, so there is nothing to fetch and no way for
 * the list here to drift from what `POST /authz/roles/from-template` accepts.
 */
export default async function RolesPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('roles');

  try {
    const roles = await apiClient.listRoles(session.accessToken);
    const templates = ROLE_TEMPLATES.map((tpl) => ({
      key: tpl.key,
      name: tpl.name,
      description: tpl.description,
      grants: tpl.grants.length,
    }));
    // A tenant that already has a role with the template's key cannot create it again — the
    // API answers 409, so the button is filtered out instead of offered and then refused.
    const existing = new Set(roles.map((r) => r.key));

    return <RolesClient initial={roles} templates={templates.filter((tpl) => !existing.has(tpl.key))} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess')} description={t('noAccessHint')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
