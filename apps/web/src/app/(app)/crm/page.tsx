import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import type { LeadStageKind, LeadSource } from '@akechi/contracts';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { CrmClient } from './crm-client';

/**
 * The admissions board (E19).
 *
 * One page, three views — board, list and the follow-up inbox — chosen by a URL parameter rather
 * than three routes, because they are three readings of the same working set and a counsellor
 * switches between them all day.
 */
export default async function CrmPage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string;
    q?: string;
    stage?: string;
    owner?: string;
    source?: string;
    kind?: string;
    page?: string;
  }>;
}) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('crm');
  const params = await searchParams;
  const view = params.view === 'list' || params.view === 'tasks' ? params.view : 'board';

  try {
    const pipelines = await apiClient.crmPipelines(session.accessToken).catch((err: unknown) => {
      // `crm.pipeline.view` is a separate key from `crm.lead.view`. A counsellor holds both, but a
      // role that holds only the second still gets a working list view rather than an error page.
      if (err instanceof ApiError && err.status === 403) return { items: [] };
      throw err;
    });
    const pipeline = pipelines.items.find((item) => item.isDefault) ?? pipelines.items[0] ?? null;

    const [leads, tasks, members, courses, views] = await Promise.all([
      apiClient.crmLeads(session.accessToken, {
        q: params.q,
        stageId: params.stage,
        ownerId: params.owner,
        source: params.source as LeadSource | undefined,
        kind: params.kind as LeadStageKind | undefined,
        page: params.page ? Number(params.page) : 1,
        // The board shows every open enquiry at once; the list pages.
        pageSize: view === 'board' ? 100 : 25,
      }),
      view === 'tasks' ? apiClient.crmTasks(session.accessToken).catch(() => null) : Promise.resolve(null),
      apiClient
        .listMembers(session.accessToken, { limit: 200 })
        .then((result) => result.items.map((item) => ({ id: item.id, name: item.name })))
        .catch(() => []),
      apiClient
        .listCourses(session.accessToken, { pageSize: 100 })
        .then((result) => result.items.map((item) => ({ id: item.id, title: item.title })))
        .catch(() => []),
      // Saved views (E24). A reader without `data.view.view` simply gets none — the feature is
      // absent from the screen rather than shown and refused.
      apiClient
        .savedViews(session.accessToken, 'leads')
        .then((result) => result.items)
        .catch(() => []),
    ]);

    return (
      <CrmClient
        view={view}
        pipeline={pipeline}
        leads={leads}
        tasks={tasks}
        members={members}
        courses={courses}
        views={views}
        filters={{
          q: params.q ?? '',
          stage: params.stage ?? '',
          owner: params.owner ?? '',
          source: params.source ?? '',
          kind: params.kind ?? '',
        }}
      />
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
