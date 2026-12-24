import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for live classes (E15) and attendance registers (FR-ATT-1/2/3).
 *
 * The register is read through here rather than on the server component, because it is opened on
 * demand per class; everything else is a write. `join` returns the meeting link — which is why it
 * is a POST and why the API audits it: "who was given the link, and when" is the question an
 * attendance dispute turns on.
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: /^live\/sessions$/, methods: ['POST'] },
  { re: new RegExp(`^live/sessions/${UUID}$`), methods: ['PATCH', 'DELETE'] },
  { re: new RegExp(`^live/sessions/${UUID}/cancel$`), methods: ['POST'] },
  // Calls off the rest of a repeating set (FR-LIV-2), leaving the weeks already held alone.
  { re: new RegExp(`^live/sessions/${UUID}/cancel-series$`), methods: ['POST'] },
  { re: new RegExp(`^live/sessions/${UUID}/join$`), methods: ['POST'] },
  { re: new RegExp(`^live/sessions/${UUID}/attendance$`), methods: ['GET', 'POST'] },
  // Attendance registers (FR-ATT-1/2/3).
  { re: new RegExp(`^courses/${UUID}/attendance$`), methods: ['GET'] },
  { re: new RegExp(`^courses/${UUID}/attendance/rule$`), methods: ['PUT', 'DELETE'] },
  { re: new RegExp(`^live/sessions/${UUID}/check-in-code$`), methods: ['PUT'] },
  { re: new RegExp(`^live/sessions/${UUID}/check-in$`), methods: ['POST'] },
  { re: /^live\/regularizations$/, methods: ['GET'] },
  { re: new RegExp(`^live/regularizations/${UUID}/decide$`), methods: ['POST'] },
  { re: new RegExp(`^live/sessions/${UUID}/regularizations$`), methods: ['POST'] },
  { re: /^learn\/regularizations$/, methods: ['GET'] },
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
    return NextResponse.json({ error: 'Unknown live-class operation' }, { status: 404 });
  }

  const body = method === 'DELETE' || method === 'GET' ? undefined : await req.text();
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
    return NextResponse.json({ error: 'Live-class service unavailable' }, { status: 502 });
  }
}

export function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'GET');
}
export function POST(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'POST');
}
export function PATCH(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'PATCH');
}
export function PUT(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'PUT');
}
export function DELETE(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'DELETE');
}
