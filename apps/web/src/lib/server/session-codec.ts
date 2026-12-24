/**
 * Pure session-cookie codec — no Next.js imports, so it runs anywhere (node tests,
 * the edge middleware, route handlers). The Next bindings (read/write cookies) live in
 * `session.ts` and build on these.
 */

export const SESSION_COOKIE = 'akechi_session';

export interface SessionPayload {
  accessToken: string;
  refreshToken: string;
  tenantId: string;
  /**
   * Unix seconds of the last request this session made. Drives the idle timeout.
   *
   * Optional because cookies issued before this existed do not carry it — treating a missing
   * value as "expired" would sign out every logged-in user the moment this deploys, which is a
   * self-inflicted incident. Missing means "start the clock now".
   */
  lastSeenAt?: number;
  /** Unix seconds the session began. Drives the absolute cap, which activity cannot extend. */
  startedAt?: number;
}

/**
 * How long a session may sit untouched before it is over.
 *
 * The product had no idle timeout at all: middleware silently refreshed the access token
 * whenever it neared expiry, so a session left open on a shared machine — a computer lab, a
 * coaching-centre front desk, the family tablet this product explicitly supports — stayed live
 * indefinitely. For the stated market that is a procurement checkbox, not a nicety.
 *
 * Thirty minutes is the common default for an application holding student records. It is not
 * per-tenant configurable yet; `session_policies` in docs/06 is where that belongs, and until
 * that table exists a constant that is actually enforced beats a setting that is not.
 */
export const IDLE_LIMIT_SECONDS = 30 * 60;

/**
 * The hard ceiling, which activity does not extend.
 *
 * An idle timeout alone can be defeated by anything that keeps making requests — a background
 * poll, a tab left on a page with a live badge (which this product has). The absolute cap is what
 * guarantees re-authentication eventually happens regardless.
 */
export const ABSOLUTE_LIMIT_SECONDS = 12 * 60 * 60;

/** Why a session ended, so /login can say something true rather than "please sign in". */
export type SessionEndReason = 'idle' | 'expired';

/**
 * Whether this session is over, and why.
 *
 * Absolute is checked first: when both have elapsed the honest message is the one the user
 * cannot avoid next time, and "you were signed out for inactivity" invites them to try being
 * more active about a limit that is not about activity.
 */
export function sessionEndReason(payload: SessionPayload, nowSeconds: number): SessionEndReason | null {
  const { startedAt, lastSeenAt } = payload;
  if (startedAt !== undefined && nowSeconds - startedAt >= ABSOLUTE_LIMIT_SECONDS) return 'expired';
  if (lastSeenAt !== undefined && nowSeconds - lastSeenAt >= IDLE_LIMIT_SECONDS) return 'idle';
  return null;
}

/**
 * Whether `lastSeenAt` is stale enough to be worth rewriting the cookie.
 *
 * Every `Set-Cookie` on a navigation costs a header on the response and defeats any downstream
 * caching of it, and the idle limit is measured in minutes — second-level precision buys nothing.
 * A minute of granularity keeps the writes rare while leaving the limit accurate to well within
 * the tolerance anyone could notice.
 */
export function shouldBumpLastSeen(
  payload: SessionPayload,
  nowSeconds: number,
  minIntervalSeconds = 60,
): boolean {
  if (payload.lastSeenAt === undefined) return true;
  return nowSeconds - payload.lastSeenAt >= minIntervalSeconds;
}

const isProd = process.env.NODE_ENV === 'production';

/** Cookie attributes. Lax lets top-level navigation carry it; cross-site writes are
 *  additionally rejected by the API's `Sec-Fetch-Site` check — which for a long time this
 *  comment asserted and no code performed. It exists now:
 *  `apps/api/src/common/middleware/fetch-metadata.middleware.ts`. Secure in production only. */
export const cookieOptions = {
  httpOnly: true,
  secure: isProd,
  sameSite: 'lax',
  path: '/',
  // 30 days — matches the API session TTL; the access token inside is refreshed well before.
  maxAge: 30 * 24 * 60 * 60,
} as const;

// base64url via Web APIs (btoa/atob + TextEncoder) so this runs unchanged on the edge
// runtime (middleware) as well as node — `Buffer` does not exist on the edge.
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): Uint8Array {
  const b64 = value
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(value.length / 4) * 4, '=');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function serializeSession(payload: SessionPayload): string {
  return toBase64Url(textEncoder.encode(JSON.stringify(payload)));
}

export function parseSession(value: string | undefined | null): SessionPayload | null {
  if (!value) return null;
  try {
    const json = textDecoder.decode(fromBase64Url(value));
    const obj = JSON.parse(json) as Partial<SessionPayload>;
    if (
      typeof obj.accessToken === 'string' &&
      typeof obj.refreshToken === 'string' &&
      typeof obj.tenantId === 'string'
    ) {
      return {
        accessToken: obj.accessToken,
        refreshToken: obj.refreshToken,
        tenantId: obj.tenantId,
        // Carried through only when present and numeric, so a hand-edited or pre-upgrade cookie
        // degrades to "no timestamps" rather than to a NaN comparison that is false forever —
        // which would silently disable the timeout it exists to enforce.
        ...(typeof obj.lastSeenAt === 'number' ? { lastSeenAt: obj.lastSeenAt } : {}),
        ...(typeof obj.startedAt === 'number' ? { startedAt: obj.startedAt } : {}),
      };
    }
    return null;
  } catch {
    return null;
  }
}

/** Decode a JWT's `exp` (seconds) WITHOUT verifying — the API verifies; the BFF only
 *  needs to know whether to refresh proactively. Returns null if unreadable. */
export function decodeJwtExp(token: string): number | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(textDecoder.decode(fromBase64Url(parts[1] ?? ''))) as {
      exp?: unknown;
    };
    return typeof payload.exp === 'number' ? payload.exp : null;
  } catch {
    return null;
  }
}

/**
 * The `imp` claim: the id of whoever is impersonating, or null in an ordinary session.
 *
 * Read without verifying, like `exp` above and for the same reason — the API verifies every call,
 * and this only decides whether to render a banner. A forged `imp` gets someone a banner saying
 * they are impersonating, which is not a capability.
 *
 * The banner is the point. A support session that looks identical to a real one is how someone
 * takes an action believing they are themselves, and it is why this claim is worth reading at all.
 */
export function decodeImpersonator(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(textDecoder.decode(fromBase64Url(parts[1] ?? ''))) as { imp?: unknown };
    return typeof payload.imp === 'string' ? payload.imp : null;
  } catch {
    return null;
  }
}

/** True if the access token is expired or within `skewSeconds` of expiring. A token
 *  with no readable exp is treated as expired so we refresh rather than send a dud. */
export function isAccessTokenExpiring(token: string, nowSeconds: number, skewSeconds = 60): boolean {
  const exp = decodeJwtExp(token);
  if (exp === null) return true;
  return exp - skewSeconds <= nowSeconds;
}
