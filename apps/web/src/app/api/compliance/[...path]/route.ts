import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for compliance actions (E4): retention policies, legal holds, data-subject requests.
 *
 * Allowlisted paths only, bearer attached server-side, `audit.compliance.manage` enforced by the
 * API. The allowlist matters more here than anywhere else in the app: these routes delete data and
 * carry out erasures, so "which paths will this proxy carry at all" must be a decision someone
 * made on purpose rather than a consequence of a wildcard.
 *
 * The DSR export is a GET through here (not the api-client) because it is triggered by a click and
 * rendered for review; it returns a document and never writes a file to disk.
 */
const UUID = '[0-9a-fA-F-]{36}';
const SUBJECT = '[A-Z_]{4,40}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: /^retention$/, methods: ['POST'] },
  { re: new RegExp(`^retention/${SUBJECT}$`), methods: ['DELETE'] },
  { re: /^retention\/apply$/, methods: ['POST'] },
  { re: /^holds$/, methods: ['POST'] },
  { re: new RegExp(`^holds/${UUID}/release$`), methods: ['POST'] },
  { re: /^dsr$/, methods: ['POST'] },
  { re: new RegExp(`^dsr/${UUID}/decide$`), methods: ['POST'] },
  { re: new RegExp(`^dsr/${UUID}/export$`), methods: ['GET'] },
  { re: new RegExp(`^dsr/${UUID}/erase$`), methods: ['POST'] },
];

async function forward(req: Request, ctx: { params: Promise<{ path: string[] }> }, method: string) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { path } = await ctx.params;
  const joined = path.join('/');
  if (!ALLOW.some((a) => a.re.test(joined) && a.methods.includes(method))) {
    return NextResponse.json({ error: 'Unknown compliance operation' }, { status: 404 });
  }

  const body = method === 'DELETE' || method === 'GET' ? undefined : await req.text();
  try {
    const res = await apiFetch(`${API_URL}/compliance/${joined}`, {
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
    return NextResponse.json({ error: 'Compliance service unavailable' }, { status: 502 });
  }
}

export function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'GET');
}
export function POST(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'POST');
}
export function DELETE(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'DELETE');
}
