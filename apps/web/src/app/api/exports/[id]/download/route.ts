import { NextResponse } from 'next/server';
import { readSession } from '../../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../../lib/server/api-fetch';

/**
 * Downloading an export (E24).
 *
 * A plain proxy with a session attached: the API re-checks on every fetch that this file belongs
 * to this caller and has not expired. That is why the file streams through here rather than being
 * handed out as a signed URL — a signed URL, once issued, is a bearer token for whoever ends up
 * with it, and this is a spreadsheet of personal data.
 */

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') {
    return NextResponse.json({ error: 'Cross-site request rejected' }, { status: 403 });
  }

  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { id } = await ctx.params;
  if (!/^[0-9a-fA-F-]{36}$/.test(id)) {
    return NextResponse.json({ error: 'Unknown export' }, { status: 404 });
  }

  try {
    const res = await apiFetch(`${API_URL}/exports/${id}/download`, {
      cache: 'no-store',
      headers: { authorization: `Bearer ${session.accessToken}` },
    });
    if (!res.ok) {
      const text = await res.text();
      return new NextResponse(text || null, {
        status: res.status,
        headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' },
      });
    }
    return new NextResponse(res.body, {
      status: 200,
      headers: {
        'content-type': res.headers.get('content-type') ?? 'text/csv; charset=utf-8',
        'content-disposition': res.headers.get('content-disposition') ?? 'attachment',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Export service unavailable' }, { status: 502 });
  }
}
