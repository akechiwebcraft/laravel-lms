import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { API_URL, apiFetch } from '../../../../lib/server/api-fetch';

/**
 * BFF proxy for finance (E18). Every path here moves money or the record of it, so the allowlist
 * is deliberately narrow: raise, issue, void, take a payment, write a credit note. The API audits
 * all five.
 */
const UUID = '[0-9a-fA-F-]{36}';

const ALLOW: { re: RegExp; methods: string[] }[] = [
  { re: /^invoices$/, methods: ['POST'] },
  { re: new RegExp(`^invoices/${UUID}/(issue|void|payments|refund)$`), methods: ['POST'] },
  { re: /^fee-plans$/, methods: ['POST'] },
  { re: new RegExp(`^fee-plans/${UUID}$`), methods: ['PATCH', 'DELETE'] },
  // Pricing rules and the discounts drawn from them (FR-FIN-2).
  { re: /^tax-rates$/, methods: ['POST'] },
  { re: new RegExp(`^tax-rates/${UUID}$`), methods: ['PATCH'] },
  { re: /^coupons$/, methods: ['POST'] },
  { re: new RegExp(`^coupons/${UUID}$`), methods: ['PATCH'] },
  { re: /^scholarships$/, methods: ['POST'] },
  { re: new RegExp(`^scholarships/${UUID}$`), methods: ['PATCH'] },
  { re: new RegExp(`^invoices/${UUID}/discounts$`), methods: ['POST'] },
  { re: new RegExp(`^invoices/${UUID}/discounts/${UUID}$`), methods: ['DELETE'] },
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
    return NextResponse.json({ error: 'Unknown finance operation' }, { status: 404 });
  }

  const body = method === 'DELETE' ? undefined : await req.text();
  try {
    // The API namespaces these under /finance; the proxy path drops it, so it is put back here.
    const res = await apiFetch(`${API_URL}/finance/${joined}`, {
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
    return NextResponse.json({ error: 'Finance service unavailable' }, { status: 502 });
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
