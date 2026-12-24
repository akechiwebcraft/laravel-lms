import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for assignments (E14). Reads go through server components and `api-client`; this
 * carries the writes — a teacher setting and marking work, and a learner handing it in.
 *
 * Same allowlist discipline as every other proxy: an explicit path shape per method, so it can
 * never become a general API tunnel. The session bearer is attached here, so no token reaches
 * client JS, and the API enforces the permissions — this file is a pipe, not a policy.
 *
 * File hand-ins (`SubmissionKind.FILE`) added multipart uploads and byte downloads to that list,
 * so those bodies are forwarded verbatim rather than re-encoded, exactly as the media proxy does:
 * reading a multipart body as text corrupts the boundary and mangles binary content.
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: /^assignments$/, methods: ['POST'] },
  { re: new RegExp(`^assignments/${UUID}$`), methods: ['PATCH', 'DELETE'] },
  { re: new RegExp(`^assignments/${UUID}/(publish|close)$`), methods: ['POST'] },
  { re: new RegExp(`^assignments/${UUID}/submissions$`), methods: ['POST'] },
  { re: new RegExp(`^submissions/${UUID}/grade$`), methods: ['POST'] },
  // ---- file hand-ins ----
  { re: new RegExp(`^learn/assignments/${UUID}/files$`), methods: ['POST'] },
  { re: new RegExp(`^learn/files/${UUID}$`), methods: ['DELETE'] },
  { re: new RegExp(`^learn/files/${UUID}/content$`), methods: ['GET'] },
  { re: new RegExp(`^submissions/${UUID}/files/${UUID}/content$`), methods: ['GET'] },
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
    return NextResponse.json({ error: 'Unknown assignment operation' }, { status: 404 });
  }

  const headers: Record<string, string> = { authorization: `Bearer ${session.accessToken}` };
  const init: RequestInit & { duplex?: 'half' } = { method, cache: 'no-store', headers };
  const contentType = req.headers.get('content-type');

  if (method !== 'GET' && method !== 'DELETE') {
    if (contentType?.startsWith('multipart/form-data')) {
      // Verbatim, boundary and all. `duplex: 'half'` is required to stream a request body
      // through undici.
      headers['content-type'] = contentType;
      init.body = req.body;
      init.duplex = 'half';
    } else {
      headers['content-type'] = 'application/json';
      init.body = await req.text();
    }
  }

  try {
    const res = await apiFetch(`${API_URL}/${joined}`, init);
    // Stream the response body straight back — a download's bytes, or a JSON envelope.
    const outHeaders = new Headers();
    for (const header of ['content-type', 'content-length', 'content-disposition']) {
      const value = res.headers.get(header);
      if (value) outHeaders.set(header, value);
    }
    return new NextResponse(res.body, { status: res.status, headers: outHeaders });
  } catch {
    return NextResponse.json({ error: 'Assignment service unavailable' }, { status: 502 });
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
export function DELETE(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, 'DELETE');
}
