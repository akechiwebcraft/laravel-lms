import { cache } from 'react';
import type { Me } from '@akechi/contracts';
import { apiClient, ApiError } from './api-client';
import { readSession } from './session';

/**
 * Resolve the current user for a server render (layouts, pages).
 *
 * Middleware keeps the access token fresh before the request reaches here, so a plain
 * `/auth/me` normally succeeds. A 401 means the session is genuinely gone (revoked, or
 * refresh failed) → treat as signed out. Any other API error is a real fault and is
 * allowed to surface rather than being disguised as "logged out".
 *
 * Wrapped in React `cache()` so it resolves **once per request**, not once per caller.
 * `(app)/layout.tsx` calls it on every navigation and several pages call it again for
 * themselves, so those pages were making two identical `/auth/me` round trips (12-80ms
 * each) to answer a question that cannot change mid-render. The cache is per-request — it
 * is not a session cache, and a revoked session is still noticed on the very next request.
 */
export const getServerSession = cache(async (): Promise<Me | null> => {
  const session = await readSession();
  if (!session) return null;

  try {
    return await apiClient.me(session.accessToken);
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
});
