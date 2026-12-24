import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { FieldsClient } from './fields-client';

/**
 * Extra fields and approval chains (E27) — the two configuration surfaces that make an
 * institute's own process fit without a release.
 *
 * One screen for both because they are the same kind of decision from an administrator's side:
 * what this institute records, and who decides what. They are separate keys, and each panel is
 * gated on its own.
 */
export default async function FieldsPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('fields');

  try {
    const [fields, rules, members] = await Promise.all([
      apiClient.customFields(session.accessToken),
      apiClient.approvalRules(session.accessToken).catch(() => ({ items: [] })),
      apiClient.listMembers(session.accessToken, { limit: 200 }).catch(() => ({ items: [] })),
    ]);
    return <FieldsClient fields={fields.items} rules={rules.items} members={members.items} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
