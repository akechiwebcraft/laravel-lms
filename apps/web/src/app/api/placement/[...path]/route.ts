import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for placements and interviews (E22).
 *
 * Writes only; lists come through `apiClient` server-side. Note what the allowlist does *not*
 * contain: any path that names a panellist or a candidate. Applying is the session's own act and
 * filing a scorecard is the session's own opinion — the API takes neither from a URL.
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: /^placement\/drives$/, methods: ['POST'] },
  { re: new RegExp(`^placement/drives/${UUID}$`), methods: ['PUT', 'DELETE'] },
  { re: /^placement\/jobs$/, methods: ['POST'] },
  { re: new RegExp(`^placement/jobs/${UUID}$`), methods: ['PUT', 'DELETE'] },
  { re: new RegExp(`^placement/jobs/${UUID}/(status|apply)$`), methods: ['POST'] },
  { re: new RegExp(`^placement/applications/${UUID}/stage$`), methods: ['POST'] },
  { re: /^interviews$/, methods: ['POST'] },
  { re: new RegExp(`^interviews/${UUID}$`), methods: ['PUT', 'DELETE'] },
  { re: new RegExp(`^interviews/${UUID}/(status|scorecard)$`), methods: ['POST'] },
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
    return NextResponse.json({ error: 'Unknown placement operation' }, { status: 404 });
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
    return NextResponse.json({ error: 'Placements unavailable' }, { status: 502 });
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
