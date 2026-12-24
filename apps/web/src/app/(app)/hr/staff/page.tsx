import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { StaffClient } from './staff-client';

/**
 * The staff directory (E25).
 *
 * The people list comes from the members directory rather than a second copy of it: a staff
 * record attaches to an account that already exists, so the form offers the institute's members
 * and nothing else. Leave types come along because entitlements are set from this screen — it is
 * the one place a person and a policy are both in view.
 */
export default async function StaffPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('staff');

  try {
    const [staff, members, types, fields] = await Promise.all([
      apiClient.staffList(session.accessToken, true),
      apiClient.listMembers(session.accessToken, { limit: 200 }).catch(() => ({ items: [] })),
      apiClient.leaveTypes(session.accessToken).catch(() => ({ items: [] })),
      // The institute's own extra fields (E27). Absent when the reader cannot see the registry,
      // which is a legitimate state rather than an error — they simply get the built-in form.
      apiClient.customFields(session.accessToken, 'STAFF').catch(() => ({ items: [] })),
    ]);
    return (
      <StaffClient
        staff={staff.items}
        members={members.items}
        leaveTypes={types.items}
        fields={fields.items}
      />
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
