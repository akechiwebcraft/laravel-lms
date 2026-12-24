import type { Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiClient, ApiError } from '../../../../lib/server/api-client';

/** Everything published: posts, news and events in one list (E21). */
export default async function PublicPosts({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;

  let posts;
  try {
    posts = await apiClient.publicSitePosts(slug);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }

  return (
    <>
      <h1 className="text-2xl font-semibold text-fg">News &amp; events</h1>

      {posts.items.length === 0 ? (
        <p className="mt-4 text-fg-muted">Nothing has been published yet.</p>
      ) : (
        <ul className="mt-6 space-y-4">
          {posts.items.map((post) => (
            <li key={post.slug} className="rounded-lg border border-border p-4">
              <Link
                href={`/s/${slug}/blog/${post.slug}` as Route}
                className="text-lg font-medium text-fg hover:underline"
              >
                {post.title}
              </Link>
              <p className="mt-1 text-sm text-fg-muted">
                {post.kind === 'EVENT' && post.eventAt
                  ? new Date(post.eventAt).toLocaleString('en-IN')
                  : post.publishedAt && new Date(post.publishedAt).toLocaleDateString('en-IN')}
                {post.location && ` · ${post.location}`}
              </p>
              {post.excerpt && <p className="mt-2 text-sm text-fg-muted">{post.excerpt}</p>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
