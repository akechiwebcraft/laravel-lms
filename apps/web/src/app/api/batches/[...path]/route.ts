import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for batch (section) writes (E8.2). Same shape as the enrolment/media proxies: it
 * attaches the session bearer and forwards ONLY allowlisted paths, so it can never become a
 * general "call any API endpoint with my token" hole. The API enforces every `learn.batch.*`
 * permission. Reads (the batch list) are fetched server-side via the api-client, not here.
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: new RegExp(`^courses/${UUID}/batches$`), methods: ['POST'] },
  { re: new RegExp(`^batches/${UUID}$`), methods: ['PATCH', 'DELETE'] },
  { re: new RegExp(`^batches/${UUID}/members$`), methods: ['POST'] },
  { re: new RegExp(`^batches/${UUID}/members/${UUID}$`), methods: ['DELETE'] },
  { re: new RegExp(`^batches/${UUID}/transfer$`), methods: ['POST'] },
  { re: new RegExp(`^batches/${UUID}/waitlist$`), methods: ['POST'] },
  { re: new RegExp(`^batches/${UUID}/waitlist/${UUID}$`), methods: ['DELETE'] },
  { re: new RegExp(`^batches/${UUID}/waitlist/${UUID}/promote$`), methods: ['POST'] },
  { re: new RegExp(`^batches/${UUID}/timetable$`), methods: ['POST'] },
  { re: new RegExp(`^timetable/${UUID}$`), methods: ['DELETE'] },
];

async function forward(req: Request, ctx: { params: Promise<{ path: string[] }> }, method: string) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { path } = await ctx.params;
  const joined = path.join('/');
  if (!ALLOW.some((a) => a.re.test(joined) && a.methods.includes(method))) {
    return NextResponse.json({ error: 'Unknown batch operation' }, { status: 404 });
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
    return NextResponse.json({ error: 'Batch service unavailable' }, { status: 502 });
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
