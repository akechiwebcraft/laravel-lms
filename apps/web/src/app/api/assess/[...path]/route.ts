import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for the question bank (E13.1). Reads are done by the server components through
 * `api-client`; this exists for the authoring writes.
 *
 * Same allowlist discipline as every other proxy — an explicit path shape per method, so it can
 * never become a general API tunnel — and the session bearer is attached here, so no token
 * reaches client JS. The API enforces `assess.question.*`; this file is a pipe, not a policy.
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: /^question-banks$/, methods: ['POST'] },
  // The one read that goes through the BFF rather than a server component: the paper editor's
  // "add a question" picker searches a bank live, and a page reload per keystroke is not that.
  { re: new RegExp(`^question-banks/${UUID}/questions$`), methods: ['GET'] },
  { re: new RegExp(`^question-banks/${UUID}$`), methods: ['PATCH', 'DELETE'] },
  { re: new RegExp(`^question-banks/${UUID}/questions$`), methods: ['POST'] },
  { re: new RegExp(`^questions/${UUID}$`), methods: ['PATCH', 'DELETE'] },
  // Assessments (E13.2).
  { re: /^assessments$/, methods: ['POST'] },
  { re: new RegExp(`^assessments/${UUID}$`), methods: ['PATCH', 'DELETE'] },
  { re: new RegExp(`^assessments/${UUID}/(publish|close)$`), methods: ['POST'] },
  { re: new RegExp(`^assessments/${UUID}/sections$`), methods: ['POST'] },
  { re: new RegExp(`^assessments/${UUID}/targets$`), methods: ['PUT'] },
  { re: new RegExp(`^assessment-sections/${UUID}$`), methods: ['PATCH', 'DELETE'] },
  { re: new RegExp(`^assessment-sections/${UUID}/questions$`), methods: ['POST'] },
  { re: new RegExp(`^assessment-sections/${UUID}/questions/reorder$`), methods: ['POST'] },
  { re: new RegExp(`^paper-questions/${UUID}$`), methods: ['DELETE'] },
  // Attempts (E13.3) — the learner's own writes. Same pipe, different audience: the API decides
  // whose attempt this is, from the session, and refuses everything else.
  { re: new RegExp(`^assessments/${UUID}/attempts$`), methods: ['POST'] },
  { re: new RegExp(`^attempts/${UUID}/answers$`), methods: ['PUT'] },
  { re: new RegExp(`^attempts/${UUID}/submit$`), methods: ['POST'] },
  // Integrity signals (E28), reported by the candidate's own browser during their own sitting.
  { re: new RegExp(`^attempts/${UUID}/events$`), methods: ['POST'] },
  // Evaluation (E13.4): a marker records marks, and someone releases them.
  { re: new RegExp(`^attempts/${UUID}/evaluate$`), methods: ['POST'] },
  { re: new RegExp(`^assessments/${UUID}/release-results$`), methods: ['POST'] },
];

async function forward(req: Request, ctx: { params: Promise<{ path: string[] }> }, method: string) {
  // Cross-site writes are rejected before the session is even read.
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') {
    return NextResponse.json({ error: 'Cross-site request rejected' }, { status: 403 });
  }

  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { path } = await ctx.params;
  const joined = path.join('/');
  if (!ALLOW.some((a) => a.re.test(joined) && a.methods.includes(method))) {
    return NextResponse.json({ error: 'Unknown question-bank operation' }, { status: 404 });
  }

  const body = method === 'DELETE' || method === 'GET' ? undefined : await req.text();
  // Only the query string is carried across, never the path: `joined` is what the allowlist
  // matched, so a search parameter cannot smuggle a different resource in.
  const search = method === 'GET' ? new URL(req.url).search : '';
  try {
    const res = await apiFetch(`${API_URL}/${joined}${search}`, {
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
    return NextResponse.json({ error: 'Question bank service unavailable' }, { status: 502 });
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
