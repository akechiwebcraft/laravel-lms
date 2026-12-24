import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { CrmSettingsClient } from './settings-client';

/** How the board is shaped and who new enquiries go to — the two pieces of CRM configuration. */
export default async function CrmSettingsPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('crm');

  try {
    const [pipelines, rules, members, courses] = await Promise.all([
      apiClient.crmPipelines(session.accessToken),
      // Rules sit behind `crm.lead.assign`, which `crm.pipeline.manage` does not imply. A 403 here
      // means the panel is simply absent rather than the whole page failing.
      apiClient.crmAssignmentRules(session.accessToken).catch(() => null),
      apiClient
        .listMembers(session.accessToken, { limit: 200 })
        .then((result) => result.items.map((item) => ({ id: item.id, name: item.name })))
        .catch(() => []),
      apiClient
        .listCourses(session.accessToken, { pageSize: 100 })
        .then((result) => result.items.map((item) => ({ id: item.id, title: item.title })))
        .catch(() => []),
    ]);

    return <CrmSettingsClient pipelines={pipelines} rules={rules} members={members} courses={courses} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
