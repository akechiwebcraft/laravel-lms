import { NextResponse } from 'next/server';
import { apiClient } from '../../../../../lib/server/api-client';
import { writeSessionCookie } from '../../../../../lib/server/session';

/**
 * Where an OAuth sign-in lands.
 *
 * The provider redirected the browser to the API's callback, which created the session and
 * sent it here carrying a single-use handoff code — deliberately not the tokens, because a
 * redirect URL is kept in browser history and visible to anything that logs URLs. This
 * route trades that code for the token pair over a server-to-server call and sets the
 * httpOnly cookie, which is the only place in the system allowed to hold them.
 *
 * Every failure ends on /login with a message rather than a JSON error: the browser is
 * mid-navigation here, so a person is looking at whatever this returns.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');

  const failed = (reason: string) =>
    NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(reason)}`, url.origin));

  if (!code) {
    return failed('That sign-in link was incomplete. Try again.');
  }

  try {
    const { accessToken, refreshToken, tenantId, returnUrl } = await apiClient.exchangeOAuthCode(code);

    // `returnUrl` comes back from the server-side handoff row, not from this URL, so it
    // cannot be rewritten in the browser. Still constrained to a same-site path: an
    // absolute URL here would make this an open redirect.
    const destination =
      returnUrl && returnUrl.startsWith('/') && !returnUrl.startsWith('//') ? returnUrl : '/dashboard';

    const res = NextResponse.redirect(new URL(destination, url.origin));
    writeSessionCookie(res, { accessToken, refreshToken, tenantId });
    return res;
  } catch {
    // The code is single-use and lives two minutes; a reloaded tab is the common case.
    return failed('That sign-in link has already been used or expired. Try again.');
  }
}
