import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for authoring the public website (E21).
 *
 * Writes only. Reads come through `apiClient` server-side, and the public site does not come
 * through here at all — it has no session, so it talks to the API's public routes directly from
 * its own server components.
 *
 * The gallery (FR-CMS-4) added a multipart upload, so that body is forwarded verbatim; a
 * multipart body read as text loses its boundary and corrupts the image.
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: /^site$/, methods: ['PUT'] },
  { re: /^pages$/, methods: ['POST'] },
  { re: new RegExp(`^pages/${UUID}$`), methods: ['PUT', 'DELETE'] },
  { re: new RegExp(`^pages/${UUID}/publish$`), methods: ['POST'] },
  { re: /^posts$/, methods: ['POST'] },
  { re: new RegExp(`^posts/${UUID}$`), methods: ['PUT', 'DELETE'] },
  { re: new RegExp(`^posts/${UUID}/publish$`), methods: ['POST'] },
  { re: /^gallery$/, methods: ['POST'] },
  { re: new RegExp(`^gallery/${UUID}$`), methods: ['PUT', 'DELETE'] },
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
    return NextResponse.json({ error: 'Unknown website operation' }, { status: 404 });
  }

  const headers: Record<string, string> = { authorization: `Bearer ${session.accessToken}` };
  const init: RequestInit & { duplex?: 'half' } = { method, cache: 'no-store', headers };
  const contentType = req.headers.get('content-type');

  if (method !== 'DELETE') {
    if (contentType?.startsWith('multipart/form-data')) {
      headers['content-type'] = contentType;
      init.body = req.body;
      init.duplex = 'half';
    } else {
      headers['content-type'] = 'application/json';
      init.body = await req.text();
    }
  }

  try {
    const res = await apiFetch(`${API_URL}/cms/${joined}`, init);
    const text = await res.text();
    return new NextResponse(text || null, {
      status: res.status,
      headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' },
    });
  } catch {
    return NextResponse.json({ error: 'Website service unavailable' }, { status: 502 });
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
