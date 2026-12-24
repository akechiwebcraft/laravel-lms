import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for platform operations and data tooling (E23, E24).
 *
 * Writes only, and two of them mint a credential — an API key and a webhook secret come back in
 * the response body exactly once. That is why nothing here is cached and why the allowlist is
 * this narrow.
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: /^platform\/flags\/[a-z0-9-]{1,60}$/, methods: ['PUT'] },
  { re: /^platform\/api-keys$/, methods: ['POST'] },
  { re: new RegExp(`^platform/api-keys/${UUID}$`), methods: ['DELETE'] },
  { re: /^platform\/webhooks$/, methods: ['POST'] },
  { re: new RegExp(`^platform/webhooks/${UUID}$`), methods: ['PUT', 'DELETE'] },
  { re: new RegExp(`^platform/webhook-deliveries/${UUID}/retry$`), methods: ['POST'] },
  { re: /^views$/, methods: ['POST'] },
  { re: new RegExp(`^views/${UUID}$`), methods: ['PUT', 'DELETE'] },
  { re: /^exports$/, methods: ['POST'] },
  { re: /^crm\/leads\/bulk$/, methods: ['POST'] },
  // E27: the field registry and the approval chains.
  { re: /^platform\/custom-fields$/, methods: ['POST'] },
  { re: new RegExp(`^platform/custom-fields/${UUID}$`), methods: ['PUT'] },
  { re: /^workflow\/rules$/, methods: ['POST'] },
  { re: new RegExp(`^workflow/rules/${UUID}$`), methods: ['PUT', 'DELETE'] },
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
    return NextResponse.json({ error: 'Unknown platform operation' }, { status: 404 });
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
    return NextResponse.json({ error: 'Platform service unavailable' }, { status: 502 });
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
