import { NextResponse } from 'next/server';

/**
 * A public gallery image's bytes (FR-CMS-4).
 *
 * The only image route in the product with no session, and the only proxy here that attaches no
 * bearer at all — deliberately. It forwards to the API's own public route, which applies both
 * switches (the institute exists and is not suspended, its site is online) and confirms the image
 * belongs to that institute's gallery. Nothing about access is decided here.
 *
 * It exists because `API_URL` is a server-side address: a browser cannot reach the API directly,
 * so an `<img src>` on a public page needs a same-origin URL to point at.
 */
const API_URL = `${process.env.API_URL ?? 'http://localhost:4000'}/v1`;
const UUID = /^[0-9a-fA-F-]{36}$/;

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ slug: string; imageId: string }> },
): Promise<NextResponse> {
  const { slug, imageId } = await ctx.params;
  if (!UUID.test(imageId)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  try {
    const res = await fetch(
      `${API_URL}/public/institutes/${encodeURIComponent(slug)}/site/gallery/${imageId}`,
      { cache: 'no-store' },
    );
    const headers = new Headers();
    for (const header of ['content-type', 'content-length']) {
      const value = res.headers.get(header);
      if (value) headers.set(header, value);
    }
    // A published photograph on a public page is genuinely public and genuinely static, so it may
    // be cached — unlike every authenticated response in this app, which the BFF marks no-store.
    if (res.ok) headers.set('cache-control', 'public, max-age=3600');
    return new NextResponse(res.body, { status: res.status, headers });
  } catch {
    return NextResponse.json({ error: 'Unavailable' }, { status: 502 });
  }
}
