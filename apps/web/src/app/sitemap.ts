import type { MetadataRoute } from 'next';
import { siteNavigation } from '../config/site-navigation';
import { siteOrigin } from '../lib/site-url';

/**
 * `/sitemap.xml` for the commercial site.
 *
 * Built from the same registry the header and footer read, so a page added to the site cannot be
 * left out of the sitemap by omission — the failure mode of every hand-maintained sitemap.
 *
 * Institutes' own public sites are deliberately absent: each one has its own sitemap at
 * `/s/[slug]/sitemap.xml`, built from what that institute has published. Listing them here would
 * mean this file enumerating every tenant on the deployment, which is exactly the disclosure the
 * public API refuses elsewhere.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteOrigin();
  const lastModified = new Date();

  return [
    { url: `${origin}/`, lastModified, changeFrequency: 'monthly', priority: 1 },
    ...siteNavigation.map((item) => ({
      url: `${origin}${item.href}`,
      lastModified,
      changeFrequency: 'monthly' as const,
      priority: 0.8,
    })),
  ];
}
