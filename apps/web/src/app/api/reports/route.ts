import { NextResponse } from 'next/server';
import { readSession } from '../../../lib/server/session';
import { API_URL, apiFetch } from '../../../lib/server/api-fetch';

/**
 * Creating a report (E20).
 *
 * Its own file because `POST /api/reports` has no path segment, and a `[...path]` catch-all in
 * Next.js only matches when there is at least one. Everything else about reports goes through the
 * sibling catch-all, which carries the allowlist.
 */

export async function POST(req: Request) {
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') {
    return NextResponse.json({ error: 'Cross-site request rejected' }, { status: 403 });
  }

  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const body = await req.text();
  try {
    const res = await apiFetch(`${API_URL}/reports`, {
      method: 'POST',
      cache: 'no-store',
      headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json' },
      body,
    });
    const text = await res.text();
    return new NextResponse(text || null, {
      status: res.status,
      headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' },
    });
  } catch {
    return NextResponse.json({ error: 'Reports unavailable' }, { status: 502 });
  }
}
