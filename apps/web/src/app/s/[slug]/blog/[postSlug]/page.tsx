import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { Markdown } from '@akechi/ui';
import { apiClient, ApiError } from '../../../../../lib/server/api-client';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; postSlug: string }>;
}): Promise<Metadata> {
  const { slug, postSlug } = await params;
  try {
    const post = await apiClient.publicSitePost(slug, postSlug);
    return { title: post.seoTitle ?? post.title, description: post.seoDesc ?? post.excerpt ?? undefined };
  } catch {
    return { title: 'Not found' };
  }
}

/** One published post, news item or event (E21). */
export default async function PublicPost({
  params,
}: {
  params: Promise<{ slug: string; postSlug: string }>;
}) {
  const { slug, postSlug } = await params;

  let post;
  try {
    post = await apiClient.publicSitePost(slug, postSlug);
  } catch (err) {
    // A draft is a 404 to the world, exactly as a page that never existed is.
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }

  return (
    <article>
      <h1 className="text-2xl font-semibold text-fg">{post.title}</h1>
      <p className="mt-2 text-sm text-fg-muted">
        {post.kind === 'EVENT' && post.eventAt
          ? new Date(post.eventAt).toLocaleString('en-IN')
          : post.publishedAt && new Date(post.publishedAt).toLocaleDateString('en-IN')}
        {post.location && ` · ${post.location}`}
      </p>
      {post.body && (
        <div className="mt-6">
          <Markdown source={post.body} />
        </div>
      )}
      {post.tags.length > 0 && (
        <ul className="mt-6 flex flex-wrap gap-2">
          {post.tags.map((tag) => (
            <li key={tag} className="rounded-full border border-border px-2 py-0.5 text-xs text-fg-muted">
              {tag}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
