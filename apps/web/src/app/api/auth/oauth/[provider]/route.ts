import { NextResponse } from 'next/server';

/**
 * Start an OAuth sign-in.
 *
 * The provider handshake begins at the API (it holds the client secret and signs the
 * `state`), but the browser must not need to know the API's address — so the button points
 * here and this route sends it on. Keeping the entry point same-origin also means the
 * login page has no API URL baked into client JavaScript.
 *
 * The provider name is checked against a fixed list rather than interpolated: a path
 * segment from the URL going straight into a redirect target is how an open redirect gets
 * built by accident.
 */
const PROVIDERS = new Set(['google', 'microsoft', 'github']);

export async function GET(_req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;

  if (!PROVIDERS.has(provider)) {
    return NextResponse.json({ error: 'Unknown sign-in provider' }, { status: 404 });
  }

  const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
  return NextResponse.redirect(`${apiUrl}/v1/auth/oauth/${provider}`);
}
