import type { MetadataRoute } from 'next';
import { siteOrigin } from '../lib/site-url';

/**
 * `/robots.txt`.
 *
 * Only the commercial site and the public surfaces are worth crawling. Everything under the
 * signed-in product redirects to `/login` for a crawler anyway, so the disallow list is not a
 * security control — it is there to stop a crawler spending its budget on a few hundred redirects
 * and to keep `/login?reason=…` variants out of the index.
 *
 * `/api/` is listed for the same reason: those are the BFF's own routes, they answer JSON, and a
 * crawler has no business in them.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: ['/'],
      disallow: ['/api/', '/dashboard', '/learn', '/admin', '/settings', '/login', '/offline'],
    },
    sitemap: `${siteOrigin()}/sitemap.xml`,
  };
}
