import { getTranslations } from 'next-intl/server';
import { EmptyState, ErrorState } from '@akechi/ui';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { ChildrenClient } from './children-client';

/**
 * The parent portal (FR-IDN-13).
 *
 * Read on the server and rendered on the server: a child's records never travel to the browser as
 * a fetch the browser could repeat with a different id. The list comes from this account's own
 * guardian links, so there is no learner id to choose and nothing to gate in the client.
 *
 * A parent with no links sees an honest empty state naming who can add one — not an error, and
 * not a blank page. Until an administrator records the relationship, there is genuinely nothing
 * for them here.
 */
export default async function FamilyPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('family');

  try {
    const children = await apiClient.myChildren(session.accessToken);
    if (children.items.length === 0) {
      // The only true next action: there is nothing a parent can do in the product to link
      // themselves, so the CTA leads out rather than inventing a self-service path.
      return (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={{ label: t('empty.action'), href: '/dashboard' }}
        />
      );
    }
    return <ChildrenClient children={children} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
