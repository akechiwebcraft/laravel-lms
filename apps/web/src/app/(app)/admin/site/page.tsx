import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { getServerSession } from '../../../../lib/server/get-session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { SiteClient } from './site-client';

/** Authoring the institute's public website (E21). */
export default async function SitePage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('site');

  try {
    const [settings, pages, posts, gallery, me] = await Promise.all([
      apiClient.siteSettings(session.accessToken),
      apiClient.sitePages(session.accessToken),
      apiClient.sitePosts(session.accessToken),
      apiClient.siteGallery(session.accessToken),
      getServerSession(),
    ]);
    // The public URL is built from the institute's own slug, which is what the API routes the
    // site by. Taken from the membership rather than guessed, so the "view it" link is the URL a
    // visitor would actually use.
    const slug = me?.memberships.find((m) => m.tenantId === me.tenantId)?.tenantSlug ?? '';
    return (
      <SiteClient
        settings={settings}
        pages={pages.items}
        posts={posts.items}
        gallery={gallery.items}
        instituteSlug={slug}
      />
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
