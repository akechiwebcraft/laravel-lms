import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for authorization writes (E3): roles, assignments, overrides, delegations.
 *
 * Same shape as the batch/media proxies — it attaches the session bearer and forwards ONLY
 * allowlisted paths, so it can never become a general "call any API endpoint with my token"
 * hole. The API enforces every `authz.*` permission; this file's allowlist is about which
 * *shapes* of request the browser may cause, not about who may make them.
 *
 * Reads are fetched server-side through the api-client, not here.
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: /^roles$/, methods: ['POST'] },
  { re: /^roles\/from-template$/, methods: ['POST'] },
  { re: new RegExp(`^roles/${UUID}$`), methods: ['PATCH', 'DELETE'] },
  { re: new RegExp(`^roles/${UUID}/clone$`), methods: ['POST'] },
  { re: /^assignments$/, methods: ['POST'] },
  { re: new RegExp(`^assignments/${UUID}$`), methods: ['DELETE'] },
  { re: /^overrides$/, methods: ['POST'] },
  { re: new RegExp(`^overrides/${UUID}$`), methods: ['DELETE'] },
  { re: /^delegations$/, methods: ['POST'] },
  { re: new RegExp(`^delegations/${UUID}$`), methods: ['DELETE'] },
];

async function forward(req: Request, ctx: { params: Promise<{ path: string[] }> }, method: string) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { path } = await ctx.params;
  const joined = path.join('/');
  if (!ALLOW.some((a) => a.re.test(joined) && a.methods.includes(method))) {
    return NextResponse.json({ error: 'Unknown authorization operation' }, { status: 404 });
  }

  const body = method === 'DELETE' ? undefined : await req.text();
  try {
    const res = await apiFetch(`${API_URL}/authz/${joined}`, {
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
    return NextResponse.json({ error: 'Authorization service unavailable' }, { status: 502 });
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
