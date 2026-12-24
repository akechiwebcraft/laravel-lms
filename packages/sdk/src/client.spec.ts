import { describe, expect, it, vi } from 'vitest';
import { ApiClient } from './client';
import { ApiError, NetworkError } from './errors';

const ok = (data: unknown, status = 200) =>
  new Response(JSON.stringify({ data, meta: { requestId: 'req_1' } }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const problem = (status: number, code: string) =>
  new Response(
    JSON.stringify({
      type: 'about:blank',
      title: 'Failed',
      status,
      code,
      requestId: 'req_1',
      errors: [{ field: 'email', message: 'Must be a valid email' }],
    }),
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  );

const client = (fetchImpl: typeof globalThis.fetch, overrides = {}) =>
  new ApiClient({ baseUrl: 'http://api.test/v1/', fetch: fetchImpl, maxRetries: 2, ...overrides });

describe('ApiClient', () => {
  it('unwraps the envelope', async () => {
    const fetchImpl = vi.fn(async () => ok({ id: 'abc' }));
    await expect(client(fetchImpl).get('/tenants/abc')).resolves.toEqual({
      data: { id: 'abc' },
      meta: { requestId: 'req_1' },
    });
  });

  it('sends a correlation id on every request', async () => {
    // Typed as fetch so the mock's call tuple is inspectable; an untyped vi.fn()
    // infers `[]` and every `calls[0][1]` access becomes a type error.
    const fetchImpl = vi.fn<typeof globalThis.fetch>(async () => ok({}));
    await client(fetchImpl).get('/health');
    const init = fetchImpl.mock.calls[0]?.[1];
    const headers = init?.headers as Record<string, string> | undefined;
    expect(headers?.['X-Request-Id']).toBeTruthy();
  });

  it('maps a problem+json body to a typed error', async () => {
    const fetchImpl = vi.fn(async () => problem(422, 'VALIDATION_FAILED'));
    const error = await client(fetchImpl)
      .post('/tenants', { body: {} })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    const apiError = error as ApiError;
    expect(apiError.isValidationError).toBe(true);
    expect(apiError.toFieldErrors()).toEqual({ email: 'Must be a valid email' });
  });

  it('retries an idempotent GET on 503', async () => {
    const fetchImpl = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(problem(503, 'DEPENDENCY_UNAVAILABLE'))
      .mockResolvedValueOnce(ok({ ok: true }));

    await expect(client(fetchImpl).get('/health')).resolves.toBeTruthy();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('never retries a POST — a duplicate charge is worse than a failed one', async () => {
    const fetchImpl = vi.fn(async () => problem(503, 'DEPENDENCY_UNAVAILABLE'));
    await expect(client(fetchImpl).post('/payments', { body: {} })).rejects.toBeInstanceOf(ApiError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('does not retry a 400', async () => {
    const fetchImpl = vi.fn(async () => problem(400, 'VALIDATION_FAILED'));
    await expect(client(fetchImpl).get('/tenants')).rejects.toBeInstanceOf(ApiError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('refreshes once on 401 and replays the request', async () => {
    const fetchImpl = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(problem(401, 'UNAUTHENTICATED'))
      .mockResolvedValueOnce(ok({ id: 'me' }));
    const onUnauthorized = vi.fn(async () => true);

    await expect(
      client(fetchImpl, { onUnauthorized, getToken: () => 'token' }).get('/auth/me'),
    ).resolves.toBeTruthy();
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('gives up when the refresh fails', async () => {
    const fetchImpl = vi.fn(async () => problem(401, 'UNAUTHENTICATED'));
    const onUnauthorized = vi.fn(async () => false);
    await expect(client(fetchImpl, { onUnauthorized }).get('/auth/me')).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('wraps a transport failure as a NetworkError', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    await expect(client(fetchImpl, { maxRetries: 0 }).get('/health')).rejects.toBeInstanceOf(NetworkError);
  });

  it('handles a non-JSON error body from a proxy', async () => {
    const fetchImpl = vi.fn(
      async () => new Response('<html>502</html>', { status: 502, headers: { 'Content-Type': 'text/html' } }),
    );
    const error = (await client(fetchImpl, { maxRetries: 0 })
      .get('/health')
      .catch((e: unknown) => e)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(502);
  });

  it('serialises query parameters and drops undefined ones', async () => {
    const fetchImpl = vi.fn<typeof globalThis.fetch>(async () => ok([]));
    await client(fetchImpl).get('/courses', { query: { status: 'PUBLISHED', cursor: undefined, limit: 25 } });
    // `fetch` accepts Request | URL | string; the client always passes a string, so
    // narrow rather than String()-ing a possible object into "[object Object]".
    const target = fetchImpl.mock.calls[0]?.[0];
    const url = typeof target === 'string' ? target : String(target instanceof URL ? target.href : '');
    expect(url).toContain('status=PUBLISHED');
    expect(url).toContain('limit=25');
    expect(url).not.toContain('cursor');
  });
});
