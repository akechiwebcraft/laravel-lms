import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for media (E7.1): list, upload (multipart), stream download, delete. Like the
 * structure proxy, it attaches the session bearer and forwards ONLY allowlisted paths — never
 * a general "call any endpoint with my token" hole — so the token the browser must never see
 * stays server-side. The API still enforces every `content.media.*` permission.
 *
 * Uploads are streamed through (the multipart body, boundary and all, is forwarded verbatim);
 * downloads stream the API response body back without buffering.
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: new RegExp(`^lessons/${UUID}/media$`), methods: ['GET', 'POST'] },
  { re: new RegExp(`^lessons/${UUID}/media/external$`), methods: ['POST'] },
  { re: new RegExp(`^media/${UUID}$`), methods: ['DELETE'] },
  { re: new RegExp(`^media/${UUID}/playback-url$`), methods: ['GET'] },
  { re: new RegExp(`^media/${UUID}/content$`), methods: ['GET'] },
  { re: new RegExp(`^media/${UUID}/captions$`), methods: ['GET', 'POST'] },
  { re: new RegExp(`^captions/${UUID}$`), methods: ['DELETE'] },
  { re: new RegExp(`^captions/${UUID}/content$`), methods: ['GET'] },
  { re: new RegExp(`^media/${UUID}/chapters$`), methods: ['GET', 'POST'] },
  { re: new RegExp(`^chapters/${UUID}$`), methods: ['DELETE'] },
];

async function forward(req: Request, ctx: { params: Promise<{ path: string[] }> }, method: string) {
  // The cross-site check every other proxy carries, and this one had been missing — which made
  // upload and delete reachable from another origin with the browser's own cookie attached.
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') {
    return NextResponse.json({ error: 'Cross-site request rejected' }, { status: 403 });
  }

  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { path } = await ctx.params;
  const joined = path.join('/');
  if (!ALLOW.some((a) => a.re.test(joined) && a.methods.includes(method))) {
    return NextResponse.json({ error: 'Unknown media operation' }, { status: 404 });
  }

  const headers: Record<string, string> = { authorization: `Bearer ${session.accessToken}` };
  // Forward the request content-type (multipart boundary) verbatim for uploads.
  const contentType = req.headers.get('content-type');
  if (contentType && method === 'POST') headers['content-type'] = contentType;

  const init: RequestInit & { duplex?: 'half' } = { method, cache: 'no-store', headers };
  if (method === 'POST') {
    init.body = req.body;
    init.duplex = 'half'; // required when streaming a request body through undici
  }

  try {
    const res = await apiFetch(`${API_URL}/${joined}`, init);
    // Stream the response body straight back (download content, or a JSON envelope).
    const outHeaders = new Headers();
    for (const h of ['content-type', 'content-length', 'content-disposition']) {
      const v = res.headers.get(h);
      if (v) outHeaders.set(h, v);
    }
    return new NextResponse(res.body, { status: res.status, headers: outHeaders });
  } catch {
    return NextResponse.json({ error: 'Media service unavailable' }, { status: 502 });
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
