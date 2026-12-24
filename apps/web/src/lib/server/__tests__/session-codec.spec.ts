import { describe, expect, it } from 'vitest';
import {
  ABSOLUTE_LIMIT_SECONDS,
  IDLE_LIMIT_SECONDS,
  decodeJwtExp,
  isAccessTokenExpiring,
  parseSession,
  serializeSession,
  sessionEndReason,
  shouldBumpLastSeen,
} from '../session-codec';

// Build an unsigned JWT with a given exp for the pure decode tests (no verification here).
function jwtWithExp(exp: number): string {
  const b64 = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  return `${b64({ alg: 'HS256' })}.${b64({ sub: 'u', exp })}.signature`;
}

describe('session codec', () => {
  it('round-trips a payload through serialize/parse', () => {
    const payload = { accessToken: 'a.b.c', refreshToken: 'r-token', tenantId: 't-1' };
    const parsed = parseSession(serializeSession(payload));
    expect(parsed).toEqual(payload);
  });

  it('returns null for missing or malformed cookie values', () => {
    expect(parseSession(undefined)).toBeNull();
    expect(parseSession(null)).toBeNull();
    expect(parseSession('')).toBeNull();
    expect(parseSession('not-base64url!!!')).toBeNull();
    // valid base64url but wrong shape
    expect(parseSession(Buffer.from('{"foo":1}').toString('base64url'))).toBeNull();
  });

  it('decodes a JWT exp without verifying, and null on garbage', () => {
    expect(decodeJwtExp(jwtWithExp(1893456000))).toBe(1893456000);
    expect(decodeJwtExp('not-a-jwt')).toBeNull();
    expect(decodeJwtExp('a.b')).toBeNull();
  });

  it('flags a token as expiring within the skew window', () => {
    const now = 1_000_000;
    expect(isAccessTokenExpiring(jwtWithExp(now + 3600), now)).toBe(false); // an hour out
    expect(isAccessTokenExpiring(jwtWithExp(now + 30), now)).toBe(true); // inside 60s skew
    expect(isAccessTokenExpiring(jwtWithExp(now - 10), now)).toBe(true); // already expired
    expect(isAccessTokenExpiring('unreadable', now)).toBe(true); // no exp → refresh
  });

  it('carries the timeout clocks through a round-trip', () => {
    const payload = {
      accessToken: 'a.b.c',
      refreshToken: 'r',
      tenantId: 't-1',
      lastSeenAt: 1_000,
      startedAt: 900,
    };
    expect(parseSession(serializeSession(payload))).toEqual(payload);
  });

  it('drops non-numeric clocks rather than carrying a NaN comparison', () => {
    // A hand-edited cookie must degrade to "no timestamps", not to a comparison that is false
    // forever — which would silently disable the very timeout these fields exist to enforce.
    const forged = Buffer.from(
      JSON.stringify({ accessToken: 'a', refreshToken: 'r', tenantId: 't', lastSeenAt: 'soon' }),
    ).toString('base64url');
    expect(parseSession(forged)).toEqual({ accessToken: 'a', refreshToken: 'r', tenantId: 't' });
  });
});

describe('session limits', () => {
  const base = { accessToken: 'a', refreshToken: 'r', tenantId: 't' };
  const now = 2_000_000;

  it('lets an active session continue', () => {
    expect(sessionEndReason({ ...base, lastSeenAt: now - 60, startedAt: now - 3600 }, now)).toBeNull();
  });

  it('ends a session left untouched past the idle limit', () => {
    expect(sessionEndReason({ ...base, lastSeenAt: now - IDLE_LIMIT_SECONDS, startedAt: now }, now)).toBe(
      'idle',
    );
  });

  it('ends a session past the absolute cap however active it has been', () => {
    // The point of the cap: `lastSeenAt` is one second old and it still ends. An idle timeout
    // alone is defeated by anything that keeps making requests — and this app has a live badge
    // polling in the topbar.
    expect(
      sessionEndReason({ ...base, lastSeenAt: now - 1, startedAt: now - ABSOLUTE_LIMIT_SECONDS }, now),
    ).toBe('expired');
  });

  it('reports the absolute cap when both have elapsed', () => {
    // "Signed out for inactivity" invites someone to be more active about a limit that is not
    // about activity; the honest message is the one they cannot avoid next time.
    expect(
      sessionEndReason(
        { ...base, lastSeenAt: now - IDLE_LIMIT_SECONDS, startedAt: now - ABSOLUTE_LIMIT_SECONDS },
        now,
      ),
    ).toBe('expired');
  });

  it('never ends a session issued before the clocks existed', () => {
    // Cookies minted before this feature carry neither field. Treating that as expired would
    // sign out every logged-in user the moment it deployed.
    expect(sessionEndReason(base, now)).toBeNull();
  });

  it('bumps lastSeenAt only once the value is stale', () => {
    // A Set-Cookie on every navigation costs a header and defeats caching of the response; the
    // limit is measured in minutes, so second-level precision buys nothing.
    expect(shouldBumpLastSeen({ ...base, lastSeenAt: now - 5 }, now)).toBe(false);
    expect(shouldBumpLastSeen({ ...base, lastSeenAt: now - 61 }, now)).toBe(true);
    expect(shouldBumpLastSeen(base, now)).toBe(true);
  });
});
