import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for the gradebook (E16).
 *
 * The grid itself is read on the server, so what passes through here is the writes: an override,
 * the weighting scheme, the institute's letter/GPA scales, and which scale a course reports
 * against. Each is allow-listed by path *and* method — an unknown pair 404s rather than being
 * forwarded, so this file cannot become a general tunnel into the API.
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: new RegExp(`^courses/${UUID}/gradebook/overrides$`), methods: ['POST'] },
  { re: new RegExp(`^courses/${UUID}/gradebook/scheme$`), methods: ['PUT'] },
  { re: new RegExp(`^courses/${UUID}/gradebook/scale$`), methods: ['PUT'] },
  { re: /^grade-scales$/, methods: ['GET', 'POST'] },
  { re: new RegExp(`^grade-scales/${UUID}$`), methods: ['PUT', 'DELETE'] },
];

async function proxy(req: Request, ctx: { params: Promise<{ path: string[] }> }, method: string) {
  // Writes only ever come from our own pages; a cross-site one is rejected before it is read.
  if (method !== 'GET') {
    const site = req.headers.get('sec-fetch-site');
    if (site && site !== 'same-origin' && site !== 'none') {
      return NextResponse.json({ error: 'Cross-site request rejected' }, { status: 403 });
    }
  }

  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { path } = await ctx.params;
  const joined = path.join('/');
  if (!ALLOW.some((allowed) => allowed.re.test(joined) && allowed.methods.includes(method))) {
    return NextResponse.json({ error: 'Unknown gradebook operation' }, { status: 404 });
  }

  const body = method === 'GET' || method === 'DELETE' ? undefined : await req.text();
  try {
    const res = await apiFetch(`${API_URL}/${joined}`, {
      method,
      cache: 'no-store',
      headers: {
        authorization: `Bearer ${session.accessToken}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body,
    });
    const text = await res.text();
    return new NextResponse(text || null, {
      status: res.status,
      headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' },
    });
  } catch {
    return NextResponse.json({ error: 'Gradebook service unavailable' }, { status: 502 });
  }
}

export const GET = (req: Request, ctx: { params: Promise<{ path: string[] }> }) => proxy(req, ctx, 'GET');
export const POST = (req: Request, ctx: { params: Promise<{ path: string[] }> }) => proxy(req, ctx, 'POST');
export const PUT = (req: Request, ctx: { params: Promise<{ path: string[] }> }) => proxy(req, ctx, 'PUT');
export const DELETE = (req: Request, ctx: { params: Promise<{ path: string[] }> }) =>
  proxy(req, ctx, 'DELETE');
