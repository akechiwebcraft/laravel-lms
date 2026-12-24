import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

/**
 * The monorepo root — `apps/web/..(/..)`.
 *
 * Stated rather than inferred: Next walks up looking for a lockfile, and on a machine with a
 * stray `package-lock.json` in the home directory it picked THAT as the workspace root. With
 * `output: 'standalone'` the root decides which files get traced into the deployable bundle,
 * so an inferred-wrong root is a broken standalone build waiting to happen, not just a warning.
 */
const workspaceRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** @type {import('next').NextConfig} */
const nextConfig = {
  /**
   * `standalone` exists for one consumer: the Docker image, which copies
   * `.next/standalone` and runs `node apps/web/server.js`
   * (infrastructure/docker/web.Dockerfile). Nothing else reads it — Vercel does its own file
   * tracing, and CI neither uploads it nor deploys from it.
   *
   * It used to be produced by *every* non-Vercel build, which is 121 MB of traced
   * `node_modules` written on each `pnpm build` for nobody. On Windows it also broke the build
   * cache outright: the traced tree nests to 253-character paths, and Turborepo failed every
   * run with `IO error: provided value is too long when setting link name` while trying to save
   * `.next/**`. A cache that fails to write is a cache that can restore a partial tree, which is
   * the class of defect that produces a one-off "Failed to collect page data" nobody can
   * reproduce.
   *
   * So it is opt-in. The Dockerfile's build stage sets `NEXT_STANDALONE=1`; if that is ever
   * dropped, the image's `COPY .next/standalone` fails loudly at build time rather than
   * shipping something subtly wrong.
   */
  output: process.env.NEXT_STANDALONE === '1' ? 'standalone' : undefined,
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@akechi/authz', '@akechi/contracts', '@akechi/sdk', '@akechi/ui'],
  outputFileTracingRoot: workspaceRoot,
  turbopack: {
    root: workspaceRoot,
  },
  experimental: {
    typedRoutes: true,
    /**
     * Client-side Router Cache lifetimes.
     *
     * Next 15 ships `dynamic: 0`, which throws away a dynamic segment's payload the instant
     * you navigate away — so returning to a tab you were just on costs a full server render
     * again, and even Back does. 30s makes flicking between sidebar tabs reuse what was
     * already fetched while staying well short of anything a user would call stale; a
     * mutation still calls `router.refresh()` and busts it immediately.
     */
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
  },
  async headers() {
    /*
     * Security headers.
     *
     * CSP arrives in two parts, deliberately. A wrong CSP is indistinguishable from a broken
     * application, and this one has to cover Next's inline hydration bootstrap, per-tenant
     * branding injected as inline custom properties, blob/data media URLs, and arbitrary
     * third-party lesson embeds. Shipping a guessed strict policy would white-screen the app.
     *
     * 1. **Enforced** — only the directives that cannot break a working page. `frame-ancestors`
     *    is the modern `X-Frame-Options` (both are sent; old browsers ignore CSP, new ones
     *    prefer it); `object-src 'none'` closes plugin vectors nothing here uses; `base-uri`
     *    stops an injected `<base>` silently re-pointing every relative URL on the page;
     *    `form-action 'self'` holds because every form in the product posts same-origin — the
     *    OAuth flow is redirect-based, not a cross-origin form post.
     *
     * 2. **Report-Only** — the full policy, including the `script-src`/`style-src` that need
     *    evidence before they can be enforced. The `'unsafe-inline'`/`'unsafe-eval'` in it are
     *    the honest current state, not the target: they are there so the reports are about
     *    *other* violations. Removing them needs the nonce plumbing in
     *    docs/08-INFRA-DEVOPS.md §7, and promoting this header to the enforced one before that
     *    lands is exactly the mistake it exists to prevent.
     *
     * Set CSP_REPORT_URI to collect violations centrally; without it the browser still blocks
     * nothing and logs to its own console, which is enough to develop against.
     */
    const reportOnlyCsp = [
      "default-src 'self'",
      // youtube.com/player.vimeo.com: the IFrame Player API / Player.js scripts a lesson's
      // embedded video loads to get resume-position and completion events out of an otherwise
      // silent iframe (LearnerPlayer's YouTubeEmbedPlayer/VimeoEmbedPlayer).
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.youtube.com https://player.vimeo.com",
      // Next injects inline <style>, and tenant branding is applied as inline custom properties
      // on the server-rendered shell — there are no per-tenant builds.
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      // Uploaded media streams through the BFF (same origin); blob: covers object URLs.
      "media-src 'self' blob: data:",
      "font-src 'self' data:",
      // The browser only ever talks to the BFF; the API is never called from client JS.
      "connect-src 'self'",
      // Lesson embeds are arbitrary third-party players by design. Each frame is separately
      // contained by the `sandbox` on the element itself (see the player's LearnerMediaItem).
      'frame-src https:',
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      ...(process.env.CSP_REPORT_URI ? [`report-uri ${process.env.CSP_REPORT_URI}`] : []),
    ].join('; ');

    const enforcedCsp = [
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ');

    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Content-Security-Policy', value: enforcedCsp },
          { key: 'Content-Security-Policy-Report-Only', value: reportOnlyCsp },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
