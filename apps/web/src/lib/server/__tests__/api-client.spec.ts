import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiClient } from '../api-client';

/**
 * The BFF's error mapping.
 *
 * This exists because of a real defect: the API returns problem+json with the human
 * sentence in `title`, and this client only looked at `detail` and `message` — so every
 * message a user could act on ("This reset link is invalid or has expired") arrived as the
 * bare HTTP status text, "Unauthorized". Caught by the password-reset e2e.
 */
describe('api-client error mapping', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const problem = (status: number, body: Record<string, unknown>) =>
    fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status, statusText: 'Unauthorized' }));

  it('uses `title` when that is where the API put the message', async () => {
    problem(401, { title: 'This reset link is invalid or has expired', status: 401 });

    await expect(apiClient.resetPassword('a-token', 'a-new-password')).rejects.toMatchObject({
      status: 401,
      message: 'This reset link is invalid or has expired',
    });
  });

  it('prefers `detail` when the API elaborates', async () => {
    problem(409, {
      title: 'That already exists',
      detail: 'A record with this email already exists.',
    });

    await expect(apiClient.forgotPassword('taken@example.test')).rejects.toThrow(
      'A record with this email already exists.',
    );
  });

  it('falls back to the status text only when the body carries no message at all', async () => {
    problem(401, { status: 401, code: 'UNAUTHENTICATED' });

    await expect(apiClient.previewInvitation('a-token')).rejects.toThrow('Unauthorized');
  });

  it('throws ApiError carrying the status, so routes can pass it through', async () => {
    problem(401, { title: 'Nope' });

    const err = await apiClient.previewInvitation('a-token').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(401);
  });

  it('unwraps the success envelope', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ data: { providers: ['google'] }, meta: {} }), { status: 200 }),
    );

    await expect(apiClient.oauthProviders()).resolves.toEqual({ providers: ['google'] });
  });
});

/**
 * What happens when the API is not there, or answers with something that is not JSON.
 *
 * Both of these used to escape as something other than an `ApiError`. Every caller in the app
 * narrows with `err instanceof ApiError` — `getServerSession` is the clearest case, treating 401 as
 * signed-out and rethrowing anything else — so a `TypeError` from `fetch` or a `SyntaxError` from
 * `JSON.parse` sailed past all of them and reached the user as a crashed render rather than as the
 * status the infrastructure was trying to report.
 */
describe('api-client transport failures', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('turns a timeout into a 504 rather than letting it crash the render', async () => {
    // What `AbortSignal.timeout()` produces when it fires.
    const timeout = new Error('The operation was aborted due to timeout');
    timeout.name = 'TimeoutError';
    fetchMock.mockRejectedValue(timeout);

    const err = await apiClient.oauthProviders().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(504);
    expect((err as ApiError).message).toMatch(/did not respond/i);
  });

  it('turns a refused connection into a 503', async () => {
    // Node's fetch throws a bare TypeError for DNS and connection failures.
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    const err = await apiClient.oauthProviders().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(503);
  });

  it('passes a timeout signal to fetch', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ data: {} }), { status: 200 }));

    await apiClient.oauthProviders();

    // Guards the guard: without this, deleting the signal would leave every test above passing
    // while the timeout it describes no longer exists.
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('reports an HTML error page as its own status, not as a parse error', async () => {
    // A 502 from a reverse proxy is the everyday case: the API never saw the request, and what
    // comes back is a gateway's HTML.
    fetchMock.mockResolvedValue(
      new Response('<html><body>502 Bad Gateway</body></html>', { status: 502, statusText: 'Bad Gateway' }),
    );

    const err = await apiClient.oauthProviders().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(502);
    expect((err as ApiError).message).toBe('Bad Gateway');
  });

  it('reports unreadable success bodies as a 502 rather than returning garbage', async () => {
    // A 200 whose body is not JSON means something between here and the API rewrote the response.
    // Returning `null` would let it flow on as though the call had succeeded.
    fetchMock.mockResolvedValue(new Response('<html>hello</html>', { status: 200 }));

    const err = await apiClient.oauthProviders().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(502);
  });

  it('still accepts an empty body on a success', async () => {
    // 204s and empty 200s are legitimate; the parse guard must not turn them into failures.
    fetchMock.mockResolvedValue(new Response('', { status: 200 }));

    await expect(apiClient.oauthProviders()).resolves.toBeNull();
  });
});
