import { getTranslations } from 'next-intl/server';
import type { Route } from 'next';
import Link from 'next/link';
import { EmptyState, ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { MemberSearch } from './member-search';
import { PeopleActions } from './people-actions';

/**
 * The people directory.
 *
 * It exists because every access screen needs to name a person and there is no user module
 * yet — this is a *directory*, not user administration: no create, no edit, no deactivate,
 * because none of those endpoints exist and a button that 404s is worse than its absence.
 *
 * Search is URL-driven (`?q=`) so a filtered list is linkable and the back button works;
 * the API does the filtering, over members of this institute only.
 */
export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const session = await readSession();
  if (!session) return null;

  const { q } = await searchParams;
  const t = await getTranslations('members');

  try {
    const { items } = await apiClient.listMembers(session.accessToken, { q, limit: 100 });
    // Roles for the add-person form. A failure here is not fatal — the directory is still worth
    // showing, and `PeopleActions` renders no add form without roles to choose from.
    const roles = await apiClient.listRoles(session.accessToken).catch(() => []);

    return (
      <section aria-labelledby="members-heading" className="mx-auto w-full max-w-3xl">
        <header className="mb-6">
          <h1 id="members-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        </header>

        <MemberSearch initialQuery={q ?? ''} />

        <PeopleActions roles={roles} />

        {items.length === 0 ? (
          <EmptyState
            title={q ? t('noMatch', { query: q }) : t('empty')}
            description={q ? t('noMatchHint') : t('emptyHint')}
            action={
              q
                ? { label: t('clearSearch'), href: '/admin/users' }
                : { label: t('inviteSomeone'), href: '/admin/invitations' }
            }
          />
        ) : (
          <ul className="mt-4 space-y-2" data-testid="member-list">
            {items.map((member) => (
              <li
                key={member.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3"
              >
                <div className="min-w-0">
                  <Link
                    href={`/admin/users/${member.id}` as Route}
                    className="truncate font-medium text-fg hover:text-brand"
                  >
                    {member.name}
                  </Link>
                  <p className="mt-0.5 truncate text-xs text-fg-muted">{member.email}</p>
                </div>
                <Link
                  href={`/admin/users/${member.id}` as Route}
                  className="shrink-0 text-sm font-medium text-brand-600 hover:underline"
                >
                  {t('manageAccess')}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess')} description={t('noAccessHint')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
