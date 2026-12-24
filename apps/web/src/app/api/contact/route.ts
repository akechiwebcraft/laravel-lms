import { NextResponse } from 'next/server';
import { publicLeadSchema } from '@akechi/contracts';
import { API_URL, apiFetch } from '../../../lib/server/api-fetch';
import { zodProblem } from '../../../lib/server/problem-response';

/**
 * The commercial site's enquiry form, forwarded to the API's web-to-lead route.
 *
 * Nothing new is modelled here. `POST /v1/public/institutes/:slug/enquiries` already exists for an
 * institute's own landing page (`modules/crm/controller/public-lead.controller.ts`) — it is
 * `@Public()`, rate limited, and answers every submission with a fixed acknowledgement so it can
 * never be used to ask whether an address is on file. Our own sales enquiries are the same shape,
 * so they land in the same CRM the product sells, under a house tenant named by
 * `MARKETING_LEAD_SLUG`.
 *
 * **Unconfigured is a refusal, not a silent success.** With no slug set, this answers 503 and the
 * page shows the direct email address instead. The alternative — posting into the void and
 * thanking the visitor for it — loses the enquiry and tells them it arrived, which is the worst of
 * the available outcomes.
 *
 * **One caveat, stated because it is invisible otherwise.** The API counts its public-write limit
 * against the caller's address, and the caller here is this server, not the visitor. Every
 * submission therefore shares one bucket: five a minute for the whole site rather than five a
 * minute each. For a B2B enquiry form that ceiling is generous, and it fails safe — a 429 is
 * shown with the email fallback beside it — but a campaign that expects more than that needs the
 * visitor's address forwarded and `TRUST_PROXY_HOPS` raised to match. See DEPLOYMENT.md §9.4.
 */
export async function POST(req: Request) {
  const slug = process.env.MARKETING_LEAD_SLUG;
  if (!slug) {
    return NextResponse.json(
      { status: 503, title: 'The enquiry form is not configured on this deployment' },
      { status: 503, headers: { 'content-type': 'application/problem+json' } },
    );
  }

  /*
   * Same-origin only. This route is called by one page's own JavaScript and nothing else, so a
   * cross-site POST is either a mistake or an attempt to use our server as a relay into the CRM.
   * `Sec-Fetch-Site` is absent in older browsers, so a missing header is allowed through — the
   * header is a lock on the common case, not the only one (CLAUDE.md rule 4).
   */
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') {
    return NextResponse.json(
      { status: 403, title: 'Cross-site submissions are not accepted' },
      { status: 403, headers: { 'content-type': 'application/problem+json' } },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch (err) {
    return zodProblem(err, 'Invalid request body');
  }

  // The shared contract, not a local copy of it (rule 11) — the API parses the identical schema,
  // so a field this accepts and that rejects cannot exist.
  const parsed = publicLeadSchema.safeParse(body);
  if (!parsed.success) {
    return zodProblem(parsed.error, 'Please check the form');
  }

  const upstream = await apiFetch(
    `${API_URL}/public/institutes/${encodeURIComponent(slug)}/enquiries`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(parsed.data),
    },
  );

  // Forwarded as-is: the acknowledgement carries no information by design, and a 429 from the
  // limiter is something the form needs to show rather than flatten into a generic failure.
  return new NextResponse(upstream.body, {
    status: upstream.status,
    headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/json' },
  });
}
