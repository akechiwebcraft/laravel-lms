/**
 * The public origin this deployment is served from.
 *
 * `APP_URL` is already the canonical answer everywhere else in the system — it is the CORS
 * allow-list entry, the base for every absolute link in outbound email, and the OAuth redirect
 * base (.env.example §URLs). Introducing a second variable for the website's absolute URLs would
 * mean two values that must agree and a canonical tag that silently points at the wrong host when
 * they do not.
 *
 * `VERCEL_PROJECT_PRODUCTION_URL` is the fallback rather than the default: on Vercel it is set for
 * every deployment, so it keeps preview builds self-consistent when `APP_URL` has not been set on
 * the project yet. It carries no scheme, hence the prefix.
 */
export function siteOrigin(): string {
  const configured = process.env.APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');

  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercel) return `https://${vercel}`;

  return 'http://localhost:3000';
}
