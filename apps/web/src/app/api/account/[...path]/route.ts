import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for account self-service: change password, MFA enrolment, device sign-out.
 *
 * These are all `/auth/*` endpoints on the API, but they live under `/api/account/*` here so
 * the `/api/auth/*` namespace stays exactly the set of routes that *manage the session
 * cookie* (login, logout, refresh, switch-tenant, the OAuth landing). Mixing an allowlisted
 * catch-all into that namespace would put a wildcard next to the most security-sensitive
 * routes in the app, where a future path collision is a silent behaviour change.
 *
 * `logout-all` is not here: signing out everywhere must also clear *this* browser's cookie,
 * which a proxy cannot do — see the dedicated route.
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: /^change-password$/, methods: ['POST'] },
  // The interface language. A PATCH on the caller's own row; the API takes the user id from the
  // token, so this path carries no identity of its own.
  { re: /^locale$/, methods: ['PATCH'] },
  { re: /^mfa\/enrol$/, methods: ['POST'] },
  { re: /^mfa\/confirm$/, methods: ['POST'] },
  { re: /^mfa$/, methods: ['DELETE'] },
  { re: new RegExp(`^sessions/${UUID}$`), methods: ['DELETE'] },
];

async function forward(req: Request, ctx: { params: Promise<{ path: string[] }> }, method: string) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { path } = await ctx.params;
  const joined = path.join('/');
  if (!ALLOW.some((a) => a.re.test(joined) && a.methods.includes(method))) {
    return NextResponse.json({ error: 'Unknown account operation' }, { status: 404 });
  }

  const body = method === 'DELETE' ? undefined : await req.text();
  try {
    const res = await apiFetch(`${API_URL}/auth/${joined}`, {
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
    return NextResponse.json({ error: 'Account service unavailable' }, { status: 502 });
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
