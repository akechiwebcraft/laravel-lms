/**
 * The one way the BFF's proxy routes reach the API.
 *
 * ### Why this exists
 *
 * Thirty proxy routes each declared their own `const API_URL = ...` and called bare `fetch`.
 * Node's `fetch` has **no default timeout**, so an API that accepted the connection and then never
 * answered — a deadlocked query, a black-holed route, a container mid-OOM — held the Next route
 * handler open indefinitely. The browser's own `fetch` has no timeout either, so the button that
 * started it spun for ever with no error and nothing to retry, while the server kept the socket.
 * Under real traffic those accumulate until Next runs out of connections, and a slow dependency
 * has become an outage of something that was still healthy.
 *
 * Twenty-nine copies of the same three lines is also why it was wrong in thirty places rather than
 * one. `api-client.ts` had the identical defect and is fixed the same way; the two are separate
 * because that one parses envelopes and unwraps `{ data }`, and a proxy must not — it forwards
 * whatever the API said, byte for byte.
 *
 * ### Why it returns a Response instead of throwing
 *
 * Every proxy already ends with "read the upstream body, hand it back with the upstream status".
 * Returning a synthetic 504 keeps failures on that same path, so no proxy needed its control flow
 * changed to gain a timeout — and the browser receives a real status it can act on rather than the
 * generic 502 each proxy's `catch` would otherwise have flattened it into.
 */

/**
 * The API mounts every route under a version prefix (`setGlobalPrefix('v1')`), so the BFF talks to
 * `${API_URL}/...`. Health and metrics sit outside the prefix; the BFF never calls those.
 */
export const API_URL = `${process.env.API_URL ?? 'http://localhost:4000'}/v1`;

/**
 * 15 seconds, because the API caps its own request transaction at 10 (ADR 0006). Anything it will
 * ever answer, it answers inside that; the headroom covers the queue and the hop without cutting
 * off work that was going to succeed.
 */
export const API_TIMEOUT_MS = 15_000;

function unreachable(status: number, title: string): Response {
  // problem+json, because that is what the API itself returns on failure and what
  // `lib/problem.ts` on the client knows how to read.
  return new Response(JSON.stringify({ status, title }), {
    status,
    headers: { 'content-type': 'application/problem+json' },
  });
}

/**
 * `fetch` with a ceiling. Takes the full upstream URL, so callers keep building their own paths.
 *
 * A caller's own `signal` still wins — this only adds a bound where there was none.
 */
export async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      signal: init.signal ?? AbortSignal.timeout(API_TIMEOUT_MS),
      // The BFF is the trust boundary; never cache authenticated responses.
      cache: 'no-store',
    });
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return timedOut
      ? unreachable(504, `The service did not respond within ${API_TIMEOUT_MS / 1000} seconds.`)
      : unreachable(503, 'The service is unavailable.');
  }
}
