import { apiClient, ApiError } from '../../../../lib/server/api-client';

/**
 * `sitemap.xml` for one institute's public site (E21).
 *
 * Built from the same published-and-online rule the pages themselves use, so a sitemap can never
 * advertise a URL that answers 404 — which is the one way a sitemap actively harms a site.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const base = process.env.APP_URL ?? 'http://localhost:3000';

  let sitemap;
  try {
    sitemap = await apiClient.publicSitemap(slug);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      return new Response('Not found', { status: 404 });
    }
    throw err;
  }

  const urls = sitemap.items
    .map((item) => {
      const loc = `${base}/s/${slug}${item.path ? `/${item.path}` : ''}`;
      const lastmod = item.lastModified ? `<lastmod>${item.lastModified}</lastmod>` : '';
      return `<url><loc>${escapeXml(loc)}</loc>${lastmod}</url>`;
    })
    .join('');

  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`,
    {
      headers: { 'content-type': 'application/xml; charset=utf-8' },
    },
  );
}

/** Slugs are `[a-z0-9-]` by contract, but the base URL comes from configuration. */
function escapeXml(value: string): string {
  return value.replace(/[<>&'"]/g, (char) => {
    switch (char) {
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '&':
        return '&amp;';
      case "'":
        return '&apos;';
      default:
        return '&quot;';
    }
  });
}
