import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for CRM & admissions (E19).
 *
 * The allowlist is the point: a `[...path]` route with no list forwards anything the browser can
 * name. Everything here is a write the API audits — capture, move, assign, merge, decide, convert.
 *
 * Reads are deliberately absent. Lists and detail pages are fetched server-side through
 * `apiClient`, so the browser never needs a proxied GET, and not having one means the export route
 * (a file of names and phone numbers) has no client-reachable path at all.
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: /^pipelines$/, methods: ['POST'] },
  { re: new RegExp(`^pipelines/${UUID}$`), methods: ['PUT'] },
  { re: /^leads$/, methods: ['POST'] },
  { re: /^leads\/merge$/, methods: ['POST'] },
  { re: new RegExp(`^leads/${UUID}$`), methods: ['PATCH', 'DELETE'] },
  { re: new RegExp(`^leads/${UUID}/(move|assign|activities|tasks)$`), methods: ['POST'] },
  { re: new RegExp(`^tasks/${UUID}$`), methods: ['PATCH'] },
  { re: /^assignment-rules$/, methods: ['POST'] },
  { re: new RegExp(`^assignment-rules/${UUID}$`), methods: ['PUT', 'DELETE'] },
  { re: /^applications$/, methods: ['POST'] },
  { re: new RegExp(`^applications/${UUID}/(decision|convert)$`), methods: ['POST'] },
  // Supporting documents (FR-CRM-6). The download is the one GET on this proxy, and it is
  // narrow by construction: a single document, addressed through the application it belongs to.
  { re: new RegExp(`^applications/${UUID}/documents$`), methods: ['POST'] },
  { re: new RegExp(`^applications/${UUID}/documents/${UUID}$`), methods: ['DELETE'] },
  { re: new RegExp(`^applications/${UUID}/documents/${UUID}/content$`), methods: ['GET'] },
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
    return NextResponse.json({ error: 'Unknown admissions operation' }, { status: 404 });
  }

  const headers: Record<string, string> = { authorization: `Bearer ${session.accessToken}` };
  const init: RequestInit & { duplex?: 'half' } = { method, cache: 'no-store', headers };
  const contentType = req.headers.get('content-type');

  if (method !== 'GET' && method !== 'DELETE') {
    if (contentType?.startsWith('multipart/form-data')) {
      // A document upload: forwarded verbatim, boundary and all.
      headers['content-type'] = contentType;
      init.body = req.body;
      init.duplex = 'half';
    } else {
      headers['content-type'] = 'application/json';
      init.body = await req.text();
    }
  }

  try {
    // The API namespaces these under /crm; the proxy path drops it, so it is put back here.
    const res = await apiFetch(`${API_URL}/crm/${joined}`, init);
    const outHeaders = new Headers();
    for (const header of ['content-type', 'content-length', 'content-disposition']) {
      const value = res.headers.get(header);
      if (value) outHeaders.set(header, value);
    }
    return new NextResponse(res.body, { status: res.status, headers: outHeaders });
  } catch {
    return NextResponse.json({ error: 'Admissions service unavailable' }, { status: 502 });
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
