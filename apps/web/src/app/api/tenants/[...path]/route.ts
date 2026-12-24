import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for institute settings writes (E1): the tenant record, branding, custom domains
 * and branches. Allowlisted paths only, bearer attached server-side; the API enforces
 * `tenant.*`. Reads go through the api-client in the server component.
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: /^current$/, methods: ['PATCH'] },
  { re: /^current\/settings$/, methods: ['PATCH'] },
  // Lifecycle: a POST that can take the institute offline. Allowlisted like everything else
  // — the API still requires `tenant.tenant.manage`, this only decides what the proxy will
  // carry at all, so a new endpoint is never reachable by accident.
  { re: /^current\/status$/, methods: ['POST'] },
  { re: /^current\/branding$/, methods: ['PATCH'] },
  { re: /^current\/domains$/, methods: ['POST'] },
  { re: new RegExp(`^current/domains/${UUID}$`), methods: ['DELETE'] },
  { re: /^current\/branches$/, methods: ['POST'] },
  { re: new RegExp(`^current/branches/${UUID}$`), methods: ['PATCH', 'DELETE'] },
];

async function forward(req: Request, ctx: { params: Promise<{ path: string[] }> }, method: string) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { path } = await ctx.params;
  const joined = path.join('/');
  if (!ALLOW.some((a) => a.re.test(joined) && a.methods.includes(method))) {
    return NextResponse.json({ error: 'Unknown institute operation' }, { status: 404 });
  }

  const body = method === 'DELETE' ? undefined : await req.text();
  try {
    const res = await apiFetch(`${API_URL}/tenants/${joined}`, {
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
    return NextResponse.json({ error: 'Institute service unavailable' }, { status: 502 });
  }
}

export function POST(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'POST');
}
export function PATCH(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'PATCH');
}
export function DELETE(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'DELETE');
}
