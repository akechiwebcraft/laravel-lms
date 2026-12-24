import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for the learner surfaces: progress writes (E9.1) and media playback (E9.2). Same
 * allowlist discipline as the other proxies — it attaches the session bearer and forwards ONLY
 * these exact paths, so it can never become a general API tunnel and the token stays server-side.
 * The API enforces `learn.progress.write` / `content.media.play` AND the enrolment gate; this
 * only carries the token.
 *
 * Media/caption content is streamed straight back (the `<video>`/`<track>` elements fetch these
 * URLs directly), so the response body is piped without buffering and the content headers are
 * preserved.
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: new RegExp(`^learn/lessons/${UUID}/progress$`), methods: ['PUT'] },
  // Offline replay (E9.8) — a batch of the writes above, carried by the same proxy.
  { re: /^learn\/progress\/sync$/, methods: ['POST'] },
  { re: new RegExp(`^learn/lessons/${UUID}/media$`), methods: ['GET'] },
  { re: new RegExp(`^learn/lessons/${UUID}/content$`), methods: ['GET'] },
  { re: new RegExp(`^learn/media/${UUID}/captions$`), methods: ['GET'] },
  { re: new RegExp(`^learn/media/${UUID}/chapters$`), methods: ['GET'] },
  { re: new RegExp(`^learn/media/${UUID}/position$`), methods: ['GET', 'PUT'] },
  { re: new RegExp(`^learn/media/${UUID}/playback-url$`), methods: ['GET'] },
  { re: new RegExp(`^learn/media/${UUID}/content$`), methods: ['GET'] },
  { re: new RegExp(`^learn/captions/${UUID}/content$`), methods: ['GET'] },
  { re: new RegExp(`^learn/lessons/${UUID}/notes$`), methods: ['GET', 'POST'] },
  { re: new RegExp(`^learn/notes/${UUID}$`), methods: ['PATCH', 'DELETE'] },
  { re: new RegExp(`^learn/courses/${UUID}/notes/export$`), methods: ['GET'] },
  { re: new RegExp(`^learn/lessons/${UUID}/questions$`), methods: ['GET', 'POST'] },
  { re: new RegExp(`^learn/questions/${UUID}/answers$`), methods: ['POST'] },
  { re: new RegExp(`^learn/questions/${UUID}/resolve$`), methods: ['POST'] },
  { re: new RegExp(`^learn/questions/${UUID}$`), methods: ['DELETE'] },
  { re: new RegExp(`^learn/answers/${UUID}$`), methods: ['DELETE'] },
  { re: new RegExp(`^learn/courses/${UUID}/timetable$`), methods: ['GET'] },
];

async function forward(req: Request, ctx: { params: Promise<{ path: string[] }> }, method: string) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { path } = await ctx.params;
  const joined = path.join('/');
  if (!ALLOW.some((a) => a.re.test(joined) && a.methods.includes(method))) {
    return NextResponse.json({ error: 'Unknown learning operation' }, { status: 404 });
  }

  const headers: Record<string, string> = { authorization: `Bearer ${session.accessToken}` };
  const init: RequestInit = { method, cache: 'no-store', headers };
  if (method === 'PUT' || method === 'POST' || method === 'PATCH') {
    headers['content-type'] = 'application/json';
    init.body = await req.text();
  }

  try {
    const res = await apiFetch(`${API_URL}/${joined}`, init);
    // Stream the response body straight back (media/caption content, or a JSON envelope).
    const outHeaders = new Headers();
    for (const h of ['content-type', 'content-length', 'content-disposition']) {
      const v = res.headers.get(h);
      if (v) outHeaders.set(h, v);
    }
    return new NextResponse(res.body, { status: res.status, headers: outHeaders });
  } catch {
    return NextResponse.json({ error: 'Learning service unavailable' }, { status: 502 });
  }
}

export function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'GET');
}
export function PUT(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'PUT');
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
