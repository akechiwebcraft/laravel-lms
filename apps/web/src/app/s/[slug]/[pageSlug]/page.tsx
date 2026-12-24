import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { Markdown } from '@akechi/ui';
import { apiClient, ApiError } from '../../../../lib/server/api-client';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; pageSlug: string }>;
}): Promise<Metadata> {
  const { slug, pageSlug } = await params;
  try {
    const page = await apiClient.publicSitePage(slug, pageSlug);
    return { title: page.seoTitle ?? page.title, description: page.seoDesc ?? undefined };
  } catch {
    return { title: 'Not found' };
  }
}

/** One published page of the institute's website (E21). */
export default async function PublicPage({
  params,
}: {
  params: Promise<{ slug: string; pageSlug: string }>;
}) {
  const { slug, pageSlug } = await params;

  let page;
  try {
    page = await apiClient.publicSitePage(slug, pageSlug);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }

  return (
    <article>
      <h1 className="text-2xl font-semibold text-fg">{page.title}</h1>
      {page.body && (
        <div className="mt-6">
          <Markdown source={page.body} />
        </div>
      )}
    </article>
  );
}
