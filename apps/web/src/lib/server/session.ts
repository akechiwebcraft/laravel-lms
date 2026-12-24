import { cache } from 'react';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import {
  SESSION_COOKIE,
  type SessionPayload,
  cookieOptions,
  parseSession,
  serializeSession,
} from './session-codec';

/**
 * Next.js bindings for the session cookie. The pure codec lives in `session-codec.ts`;
 * this file only reads/writes it through Next's cookie APIs.
 */

export {
  SESSION_COOKIE,
  cookieOptions,
  parseSession,
  serializeSession,
  decodeJwtExp,
  isAccessTokenExpiring,
} from './session-codec';
export type { SessionPayload } from './session-codec';

/**
 * Read + parse the session cookie in a server component / route handler.
 *
 * `cache()`d per request: there are 130-odd call sites and a single render can hit several,
 * each re-parsing the same cookie value to the same result.
 */
export const readSession = cache(async (): Promise<SessionPayload | null> => {
  const store = await cookies();
  return parseSession(store.get(SESSION_COOKIE)?.value);
});

/**
 * Write the session cookie, stamping the timeout clocks.
 *
 * Stamped here rather than at the seven call sites that write a session, so a new sign-in path
 * cannot ship without them — a session with no `startedAt` is a session with no absolute cap,
 * and that omission is invisible until someone goes looking for it.
 *
 * `startedAt` is preserved when the caller supplies one and set to now otherwise. That single
 * rule distinguishes the two kinds of write: a *sign-in* (login, MFA, OAuth, invitation accept,
 * impersonation) passes none and starts the clock, while a *continuation* (token refresh, tenant
 * switch) passes the existing value through so the absolute cap keeps counting from the real
 * beginning. Letting a refresh reset it would leave the cap unreachable in any session that
 * stays busy — which is every session that matters.
 */
export function writeSessionCookie(res: NextResponse, payload: SessionPayload): void {
  const now = Math.floor(Date.now() / 1000);
  const stamped: SessionPayload = {
    ...payload,
    startedAt: payload.startedAt ?? now,
    lastSeenAt: now,
  };
  res.cookies.set(SESSION_COOKIE, serializeSession(stamped), cookieOptions);
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE, '', { ...cookieOptions, maxAge: 0 });
}
