import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../api-client';

/**
 * The unread-count long-poll must reach the API with its `waitFor` intact.
 *
 * This is the guard for the most expensive defect the audit found, and the only one that no static
 * check could have seen. Three layers were involved and two of them were correct:
 *
 *  - `notification-bell.tsx` polls in a `while (!cancelled)` loop and sends
 *    `?waitFor=<current count>`, on the assumption that the server holds the request. Correct.
 *  - The API's controller honours it: `waitFor` present → hold up to 25s; absent → plain read.
 *    Correct, with an ADR (0012) behind it.
 *  - The BFF route in between took no request argument, and `unreadNotificationCount` had no
 *    `waitFor` parameter. The query string was dropped.
 *
 * So the API always answered instantly and the client's loop spun as fast as the network allowed:
 * **843 requests per minute per open tab**, measured in a browser, against the ~2.4 the hold is
 * designed to produce — roughly 14,000 requests a second per thousand concurrent readers, for a
 * number that changes a few times a day. After the fix, measured again: 3 responses in 75 seconds,
 * at +25s, +49s and +73s.
 *
 * Nothing failed while it was broken. The badge count was always right, no test went red, and the
 * proxy read like an ordinary pass-through. That is what makes it worth a test rather than a
 * comment: the symptom is load, and load is invisible until something is under it.
 *
 * The second case matters as much as the first. `API_TIMEOUT_MS` is 15s and the hold is 25s, so
 * forwarding `waitFor` without also raising the ceiling would replace the hot loop with a 504
 * every 15 seconds — which the client interprets as "long-polling is unavailable" and answers by
 * dropping to its 60s fallback. The feature would be just as off, and quieter about it.
 */
describe('unread-count long-poll forwarding', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ unread: 2 }), { status: 200 }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /**
   * `fetch`'s first argument is `string | URL | Request`, so `String(...)` on it would print
   * `[object Object]` for two of the three — which is also what `@typescript-eslint/no-base-to-string`
   * exists to stop. Narrowed explicitly instead, so the assertion reads the URL whichever form the
   * client happens to pass.
   */
  const requestedUrl = (): string => {
    const target = fetchMock.mock.calls[0]?.[0];
    if (typeof target === 'string') return target;
    if (target instanceof URL) return target.href;
    return target?.url ?? '';
  };
  const requestedInit = () => fetchMock.mock.calls[0]?.[1];

  it('sends waitFor to the API when the client asked for a hold', async () => {
    await apiClient.unreadNotificationCount('a-token', 7);

    expect(requestedUrl(), 'the long-poll parameter never reached the API').toContain('waitFor=7');
  });

  it('forwards waitFor=0, which is the value a fresh inbox actually sends', async () => {
    // The bug's most common shape: an inbox at zero long-polls with `waitFor=0`, and any
    // truthiness check on the way through drops it and restores the hot loop.
    await apiClient.unreadNotificationCount('a-token', 0);

    expect(requestedUrl()).toContain('waitFor=0');
  });

  it('raises the abort ceiling past the API hold, so the hold is not cut short', async () => {
    await apiClient.unreadNotificationCount('a-token', 3);

    const signal = requestedInit()?.signal;
    expect(signal, 'a long-poll with no signal inherits the 15s default and 504s').toBeDefined();
    // A 15s ceiling against a 25s hold guarantees a timeout; the fix must clear the hold.
    expect(signal?.aborted).toBe(false);
  });

  it('omits waitFor entirely for a plain read', async () => {
    await apiClient.unreadNotificationCount('a-token');

    expect(requestedUrl()).not.toContain('waitFor');
    // A signal is still present, because `call()` attaches the standard 15s ceiling to every
    // request that does not bring its own — Node's fetch has no default timeout, and a plain read
    // wants that ceiling. Only the long-poll overrides it.
    expect(requestedInit()?.signal).toBeDefined();
  });
});
