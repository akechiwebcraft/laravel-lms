import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../lib/server/session';
import { getServerSession } from '../../../lib/server/get-session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { InterviewsClient } from './interviews-client';

/**
 * Interviews (E22).
 *
 * `?mine=1` is the panellist's own diary, and it is the **default** for anyone who cannot
 * schedule. A teacher holds `interview.interview.view` and would otherwise open this page onto
 * every interview in the institute — technically permitted, useful to nobody, and not what they
 * came for.
 */
export default async function InterviewsPage({ searchParams }: { searchParams: Promise<{ mine?: string }> }) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('interviews');
  const params = await searchParams;
  const me = await getServerSession();
  const maySchedule = me?.permissions.includes('interview.interview.schedule') ?? false;
  const mine = params.mine ? params.mine === '1' : !maySchedule;

  try {
    const interviews = await apiClient.interviews(session.accessToken, mine);
    // The picker needs names. `identity.user.view` is a separate key, so a panellist who cannot
    // read the directory simply gets no picker — and no scheduling form either, since the two
    // keys travel together on every role that has them.
    const members = maySchedule
      ? await apiClient.listMembers(session.accessToken, { limit: 200 }).catch(() => ({ items: [] }))
      : { items: [] };

    return (
      <InterviewsClient
        interviews={interviews.items}
        mine={mine}
        canSchedule={maySchedule}
        members={members.items.map((member) => ({ id: member.id, name: member.name }))}
      />
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
