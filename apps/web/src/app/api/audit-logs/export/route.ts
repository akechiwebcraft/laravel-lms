import { NextResponse } from 'next/server';
import { readSession } from '../../../../lib/server/session';
import { apiFetch } from '../../../../lib/server/api-fetch';

/**
 * Stream the audit-log CSV download through the BFF (`audit.log.export`).
 *
 * A hand-written passthrough rather than an `apiClient` call because the response is a file, not
 * JSON: the api-client unwraps the `{data}` envelope, which would corrupt a CSV body. The
 * `content-disposition` the API sets is forwarded so the browser saves it with the API's filename
 * rather than one guessed here in two places.
 *
 * Only the two filters the viewer actually offers are forwarded. Passing the browser's query
 * string through untouched is how an unintended parameter quietly becomes a supported feature.
 */
export async function GET(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const incoming = new URL(req.url);
  const query = new URLSearchParams();
  for (const key of ['entityType', 'actorId'] as const) {
    const value = incoming.searchParams.get(key);
    if (value) query.set(key, value);
  }

  const base = `${process.env.API_URL ?? 'http://localhost:4000'}/v1`;
  const suffix = query.size > 0 ? `?${query.toString()}` : '';

  try {
    const res = await apiFetch(`${base}/audit-logs/export${suffix}`, {
      method: 'GET',
      cache: 'no-store',
      headers: { authorization: `Bearer ${session.accessToken}` },
    });

    if (!res.ok) {
      // A refusal is JSON (problem+json), not a file — pass it through so the page can show why.
      const text = await res.text();
      return new NextResponse(text || null, {
        status: res.status,
        headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' },
      });
    }

    return new NextResponse(res.body, {
      status: 200,
      headers: {
        'content-type': res.headers.get('content-type') ?? 'text/csv; charset=utf-8',
        'content-disposition':
          res.headers.get('content-disposition') ?? 'attachment; filename="audit-log.csv"',
        'cache-control': 'no-store',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Audit service unavailable' }, { status: 502 });
  }
}
