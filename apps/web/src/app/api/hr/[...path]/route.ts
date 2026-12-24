import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for HR writes (E25).
 *
 * Writes only, and the allowlist is a list of *acts* rather than a path prefix: `hr/**` would
 * have handed the browser every future HR route the day it was added, including whatever the
 * payroll work eventually brings. Reads go through the server components, which attach the token
 * themselves.
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: /^hr\/staff$/, methods: ['POST'] },
  { re: new RegExp(`^hr/staff/${UUID}$`), methods: ['PUT', 'DELETE'] },
  { re: /^hr\/leave-types$/, methods: ['POST'] },
  { re: new RegExp(`^hr/leave-types/${UUID}$`), methods: ['PUT', 'DELETE'] },
  { re: /^hr\/balances$/, methods: ['PUT'] },
  { re: /^hr\/leave$/, methods: ['POST'] },
  { re: new RegExp(`^hr/leave/${UUID}/(decide|cancel)$`), methods: ['POST'] },
  { re: /^hr\/register$/, methods: ['POST'] },
  { re: /^hr\/holidays$/, methods: ['POST'] },
  { re: new RegExp(`^hr/holidays/${UUID}$`), methods: ['DELETE'] },
  { re: /^hr\/settings$/, methods: ['PUT'] },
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
    return NextResponse.json({ error: 'Unknown HR operation' }, { status: 404 });
  }

  const body = method === 'DELETE' ? undefined : await req.text();
  try {
    const res = await apiFetch(`${API_URL}/${joined}`, {
      method,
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
    return NextResponse.json({ error: 'HR service unavailable' }, { status: 502 });
  }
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
