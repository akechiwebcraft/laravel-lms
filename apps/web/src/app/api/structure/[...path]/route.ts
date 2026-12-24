import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for course-structure mutations (modules / units / lessons).
 *
 * The structure feature has a dozen small write endpoints; rather than a route file each,
 * this single handler attaches the session bearer and forwards to the API — but ONLY for
 * paths on the allowlist below, so it can never become a general "call any API endpoint
 * with my token" hole. The API still enforces every `course.{module,unit,lesson}.*`
 * permission; this only carries the token the browser must never see.
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: new RegExp(`^courses/${UUID}/modules$`), methods: ['POST'] },
  { re: new RegExp(`^courses/${UUID}/modules/reorder$`), methods: ['POST'] },
  { re: new RegExp(`^modules/${UUID}$`), methods: ['PATCH', 'DELETE'] },
  { re: new RegExp(`^modules/${UUID}/units$`), methods: ['POST'] },
  { re: new RegExp(`^modules/${UUID}/units/reorder$`), methods: ['POST'] },
  { re: new RegExp(`^units/${UUID}$`), methods: ['PATCH', 'DELETE'] },
  { re: new RegExp(`^units/${UUID}/lessons$`), methods: ['POST'] },
  { re: new RegExp(`^units/${UUID}/lessons/reorder$`), methods: ['POST'] },
  { re: new RegExp(`^lessons/${UUID}$`), methods: ['PATCH', 'DELETE'] },
  // Lesson written content (E9.7) — GET to prefill the editor, PUT to save.
  { re: new RegExp(`^lessons/${UUID}/content$`), methods: ['GET', 'PUT'] },
  // Apply a reviewed outline in one transaction (E12.2). The API requires all three
  // create permissions; this only carries the token.
  { re: new RegExp(`^courses/${UUID}/structure/apply$`), methods: ['POST'] },
];

async function forward(req: Request, ctx: { params: Promise<{ path: string[] }> }, method: string) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { path } = await ctx.params;
  const joined = path.join('/');
  if (!ALLOW.some((a) => a.re.test(joined) && a.methods.includes(method))) {
    return NextResponse.json({ error: 'Unknown structure operation' }, { status: 404 });
  }

  // GET and DELETE carry no body; sending one (even empty) upsets some runtimes.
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
    return NextResponse.json({ error: 'Structure service unavailable' }, { status: 502 });
  }
}

export function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'GET');
}
export function POST(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'POST');
}
export function PUT(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'PUT');
}
export function PATCH(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'PATCH');
}
export function DELETE(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'DELETE');
}
