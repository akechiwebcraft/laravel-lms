import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for people administration (E2): add, edit, remove, revoke a session, import, export.
 *
 * Allowlisted paths only, bearer attached server-side; the API enforces `identity.user.*` and
 * `identity.session.*`. The allowlist is what stops this becoming "call any endpoint with my
 * token" — a wildcard here would hand the browser the whole API.
 *
 * Import and export need shapes the other proxies do not: multipart in, and a CSV file out. Both
 * are handled by streaming the body through untouched rather than by parsing and re-encoding,
 * which would break the multipart boundary on the way in and the envelope-free CSV on the way out.
 *
 * An **optional** catch-all (`[[...path]]`) because `POST /api/users` has no path segments at all:
 * a plain `[...path]` matches one or more, so inviting a person would 404 here while every other
 * route worked — which reads like a permission problem rather than a routing one.
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: /^$/, methods: ['POST'] }, // POST /api/users → invite a person
  { re: /^import$/, methods: ['POST'] },
  { re: /^export$/, methods: ['GET'] },
  { re: new RegExp(`^${UUID}$`), methods: ['PATCH', 'DELETE'] },
  { re: new RegExp(`^${UUID}/sessions/${UUID}$`), methods: ['DELETE'] },
  // Recording who a learner's parent or guardian is (FR-IDN-13). Removing or re-labelling one
  // is `PATCH|DELETE /api/guardians/:id`, which is a different top-level path and so has its
  // own proxy — this allowlist is keyed on what follows `/users`.
  { re: new RegExp(`^${UUID}/guardians$`), methods: ['POST'] },
];

async function forward(req: Request, ctx: { params: Promise<{ path?: string[] }> }, method: string) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { path } = await ctx.params;
  const joined = (path ?? []).join('/');
  if (!ALLOW.some((a) => a.re.test(joined) && a.methods.includes(method))) {
    return NextResponse.json({ error: 'Unknown people operation' }, { status: 404 });
  }

  const target = `${API_URL}/users${joined ? `/${joined}` : ''}`;
  const contentType = req.headers.get('content-type') ?? '';
  const isMultipart = contentType.startsWith('multipart/form-data');

  try {
    const res = await apiFetch(target, {
      method,
      cache: 'no-store',
      headers: {
        authorization: `Bearer ${session.accessToken}`,
        // Multipart must keep the browser's own boundary parameter; overriding the content-type
        // here would make the API unable to parse the file at all.
        ...(method === 'GET' || method === 'DELETE'
          ? {}
          : { 'content-type': isMultipart ? contentType : 'application/json' }),
      },
      body: method === 'GET' || method === 'DELETE' ? undefined : Buffer.from(await req.arrayBuffer()),
    });

    // The export is a file; everything else is JSON. Forward the disposition so the browser
    // saves it under the API's filename rather than one invented in a second place.
    const disposition = res.headers.get('content-disposition');
    const body = await res.arrayBuffer();
    return new NextResponse(body, {
      status: res.status,
      headers: {
        'content-type': res.headers.get('content-type') ?? 'application/json',
        ...(disposition ? { 'content-disposition': disposition } : {}),
        'cache-control': 'no-store',
      },
    });
  } catch {
    return NextResponse.json({ error: 'People service unavailable' }, { status: 502 });
  }
}

export function GET(req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  return forward(req, ctx, 'GET');
}
export function POST(req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  return forward(req, ctx, 'POST');
}
export function PATCH(req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  return forward(req, ctx, 'PATCH');
}
export function DELETE(req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  return forward(req, ctx, 'DELETE');
}
