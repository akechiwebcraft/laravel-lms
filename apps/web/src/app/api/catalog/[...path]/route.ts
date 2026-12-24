import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for the catalog's one write: a learner joining an open course (E8.8). Reads are done
 * by the server components through `api-client`, so this proxy exists only for the button.
 *
 * Same allowlist discipline as the other proxies — one path shape, one method, the session bearer
 * attached here so no token ever reaches client JS. The API enforces `learn.enrollment.self` and
 * every rule about *which* courses may be joined; this file is a pipe, not a policy.
 */
const UUID = '[0-9a-fA-F-]{36}';
const ALLOW = new RegExp(`^${UUID}/enrol$`);

export async function POST(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  // Cross-site writes are rejected before anything else: a POST that enrols the reader is
  // exactly the kind of side effect a foreign page would like to trigger.
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') {
    return NextResponse.json({ error: 'Cross-site request rejected' }, { status: 403 });
  }

  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { path } = await ctx.params;
  const joined = path.join('/');
  if (!ALLOW.test(joined)) return NextResponse.json({ error: 'Unknown catalog operation' }, { status: 404 });

  try {
    // `joined` is what follows /api/catalog, so the API resource has to be put back on the
    // front — the segment the Next route consumed is not part of the upstream path.
    const res = await apiFetch(`${API_URL}/catalog/${joined}`, {
      method: 'POST',
      cache: 'no-store',
      headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json' },
    });
    const text = await res.text();
    return new NextResponse(text || null, {
      status: res.status,
      headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' },
    });
  } catch {
    return NextResponse.json({ error: 'Catalog service unavailable' }, { status: 502 });
  }
}
