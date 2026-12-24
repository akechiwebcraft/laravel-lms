import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../../lib/server/session';
import { getServerSession } from '../../../../../lib/server/get-session';
import { apiClient, ApiError } from '../../../../../lib/server/api-client';
import { MemberAccess } from './member-access';
import { MemberProfile } from './member-profile';
import { MemberGuardians } from './member-guardians';

/**
 * One person's access, in one place: which roles they hold, which single permissions were
 * granted or denied on top, who is currently lending them authority, and what all of that
 * adds up to.
 *
 * The access review is the point of the page. Reading a role list and inferring the answer is
 * how administrators get it wrong — `GET /authz/review/:userId` resolves it the same way the
 * guard does, DENY winning, delegations included, so what is shown is what will happen.
 *
 * Each read is permissioned separately and any of them may 403. Only the member lookup is
 * fatal (there is nothing to show without it); the rest degrade to an absent panel, because
 * half a page of true information beats an error page.
 */
export default async function MemberAccessPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return null;

  const { id } = await params;
  const t = await getTranslations('access');
  // Who is looking: the self checks below (cannot suspend or remove yourself) need the caller's
  // own id, and the session cookie holds only tokens — not an identity.
  const me = await getServerSession();

  let member;
  try {
    member = await apiClient.getMember(session.accessToken, id);
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess')} description={t('noAccessHint')} />;
    }
    if (err instanceof ApiError && err.status === 404) {
      return <ErrorState title={t('notFound')} description={t('notFoundHint')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }

  const [review, roles, delegations, sessions, guardians] = await Promise.all([
    apiClient.reviewAccess(session.accessToken, id).catch(() => null),
    apiClient.listRoles(session.accessToken).catch(() => []),
    apiClient.listDelegations(session.accessToken, id).catch(() => []),
    // `identity.session.view` is its own key, so without it the devices panel is absent rather
    // than empty — "no sessions" and "you may not see them" are different facts.
    apiClient.listMemberSessions(session.accessToken, id).catch(() => null),
    // Same rule for guardians: absent without `identity.guardian.view`, not an empty list.
    apiClient.listGuardians(session.accessToken, id).catch(() => null),
  ]);

  // Only the guardian panel needs the directory, so only fetch it when that panel will render —
  // otherwise every visitor to every person's page pays for a 200-row read they never see.
  const candidates = guardians
    ? await apiClient
        .listMembers(session.accessToken, { limit: 200 })
        .then((list) => list.items.map((item) => ({ id: item.id, name: item.name, email: item.email })))
        .catch(() => [])
    : [];

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <MemberProfile member={member} sessions={sessions} isSelf={me?.user.id === id} />
      <MemberAccess member={member} review={review} roles={roles} delegations={delegations} />
      {guardians ? (
        <MemberGuardians
          learnerId={id}
          learnerName={member.name}
          guardians={guardians}
          candidates={candidates.filter((person) => person.id !== id)}
        />
      ) : null}
    </div>
  );
}
