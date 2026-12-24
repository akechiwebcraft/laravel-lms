import type { Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Markdown } from '@akechi/ui';
import { apiClient, ApiError } from '../../../lib/server/api-client';

/** The institute's public home page (E21). */
export default async function PublicHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;

  let site;
  try {
    site = await apiClient.publicSite(slug);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }

  return (
    <>
      <h1 className="text-2xl font-semibold text-fg">{site.institute.name}</h1>
      {site.tagline && <p className="mt-2 text-lg text-fg-muted">{site.tagline}</p>}

      {/* Markdown source in, React elements out. The renderer never emits markup, so nothing an
          author typed can become script in a visitor's browser (E9.7). */}
      {site.about && (
        <div className="mt-6">
          <Markdown source={site.about} />
        </div>
      )}

      {site.upcomingEvents.length > 0 && (
        <section aria-labelledby="events-heading" className="mt-10">
          <h2 id="events-heading" className="text-lg font-semibold text-fg">
            What&apos;s on
          </h2>
          <ul className="mt-3 space-y-3">
            {site.upcomingEvents.map((event) => (
              <li key={event.slug} className="rounded-lg border border-border p-4">
                <Link
                  href={`/s/${slug}/blog/${event.slug}` as Route}
                  className="font-medium text-fg hover:underline"
                >
                  {event.title}
                </Link>
                <p className="mt-1 text-sm text-fg-muted">
                  {event.eventAt && new Date(event.eventAt).toLocaleString('en-IN')}
                  {event.location && ` · ${event.location}`}
                </p>
                {event.excerpt && <p className="mt-1 text-sm text-fg-muted">{event.excerpt}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {site.gallery.length > 0 && (
        <section aria-labelledby="gallery-heading" className="mt-10">
          <h2 id="gallery-heading" className="text-lg font-semibold text-fg">
            Gallery
          </h2>
          <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {site.gallery.map((image) => (
              <li key={image.id}>
                {/*
                  A plain `<img>`, not `next/image`: the optimizer would need this same-origin
                  route configured as a remote pattern to do anything useful, and these are
                  already-sized photographs an institute uploaded, not art-directed hero images.
                  `alt` is the caption the API required at upload — never empty, by construction.
                */}
                <img
                  src={`/s/${slug}/gallery/${image.id}`}
                  alt={image.caption}
                  loading="lazy"
                  className="aspect-[4/3] w-full rounded-lg border border-border object-cover"
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      {site.recentPosts.length > 0 && (
        <section aria-labelledby="posts-heading" className="mt-10">
          <h2 id="posts-heading" className="text-lg font-semibold text-fg">
            Latest
          </h2>
          <ul className="mt-3 space-y-3">
            {site.recentPosts.map((post) => (
              <li key={post.slug} className="rounded-lg border border-border p-4">
                <Link
                  href={`/s/${slug}/blog/${post.slug}` as Route}
                  className="font-medium text-fg hover:underline"
                >
                  {post.title}
                </Link>
                {post.publishedAt && (
                  <p className="mt-1 text-sm text-fg-muted">
                    {new Date(post.publishedAt).toLocaleDateString('en-IN')}
                  </p>
                )}
                {post.excerpt && <p className="mt-1 text-sm text-fg-muted">{post.excerpt}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
