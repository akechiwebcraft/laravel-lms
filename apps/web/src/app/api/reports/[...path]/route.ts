import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for reports (E20).
 *
 * Lists and detail are fetched server-side through `apiClient`, so the only reads allowed here
 * are the two that cannot be: running a report (a POST, because it is recorded and must never be
 * cached) and downloading one (a file the browser has to receive directly).
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  // Creating a report is `POST /api/reports`, which has no path segment and so cannot reach a
  // catch-all at all — it lives in the sibling `route.ts`.
  { re: new RegExp(`^${UUID}$`), methods: ['PUT', 'DELETE'] },
  { re: new RegExp(`^${UUID}/run$`), methods: ['POST'] },
  { re: new RegExp(`^${UUID}/export$`), methods: ['GET'] },
];

async function forward(req: Request, ctx: { params: Promise<{ path: string[] }> }, method: string) {
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') {
    return NextResponse.json({ error: 'Cross-site request rejected' }, { status: 403 });
  }

  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { path } = await ctx.params;
  const joined = path.join('/');
  if (!ALLOW.some((a) => a.re.test(joined) && a.methods.includes(method))) {
    return NextResponse.json({ error: 'Unknown report operation' }, { status: 404 });
  }

  const body = method === 'DELETE' || method === 'GET' ? undefined : await req.text();
  try {
    const res = await apiFetch(`${API_URL}/reports/${joined}`, {
      method,
      cache: 'no-store',
      headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json' },
      body,
    });

    // The export is a file: its content-disposition is what makes the browser save it rather
    // than render a page of CSV, so it is carried through rather than dropped.
    const disposition = res.headers.get('content-disposition');
    const text = await res.text();
    return new NextResponse(text || null, {
      status: res.status,
      headers: {
        'content-type': res.headers.get('content-type') ?? 'application/json',
        ...(disposition ? { 'content-disposition': disposition } : {}),
      },
    });
  } catch {
    return NextResponse.json({ error: 'Reports unavailable' }, { status: 502 });
  }
}

export function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'GET');
}
export function POST(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'POST');
}
export function PUT(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'PUT');
}
export function DELETE(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'DELETE');
}
