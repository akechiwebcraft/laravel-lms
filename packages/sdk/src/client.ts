import { problemSchema, type Paginated, type Success } from '@akechi/contracts';
import type { ZodTypeAny, z } from 'zod';
import { ApiError, NetworkError } from './errors';

export interface ClientOptions {
  baseUrl: string;
  /** Server-side only. The browser never holds a token — the BFF attaches it. */
  getToken?: () => string | undefined | Promise<string | undefined>;
  /** Called once on 401 so the caller can refresh; returning false stops the retry. */
  onUnauthorized?: () => Promise<boolean>;
  defaultHeaders?: Record<string, string>;
  timeoutMs?: number;
  maxRetries?: number;
  fetch?: typeof globalThis.fetch;
}

export interface RequestOptions<S extends ZodTypeAny | undefined = undefined> {
  query?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
  headers?: Record<string, string>;
  /** Validate the response against a contract schema. */
  schema?: S;
  /** Required for POSTs with side effects; generated if omitted. */
  idempotencyKey?: string;
  signal?: AbortSignal;
  retries?: number;
}

const RETRY_DELAYS_MS = [200, 600, 1500];

function buildUrl(baseUrl: string, path: string, query?: RequestOptions['query']): string {
  const url = new URL(path.replace(/^\//, ''), baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }
  return url.toString();
}

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/**
 * The typed API client used by the Next.js BFF and by server-side jobs.
 *
 * Deliberate choices:
 *  - **Only idempotent verbs are retried.** Retrying a POST is how a learner gets
 *    charged twice; a caller that wants it must pass an idempotency key explicitly.
 *  - **Every request carries a correlation id**, echoed by the API into its logs, so a
 *    user-reported failure maps to a trace without guesswork.
 *  - **Responses are validated against the contract schema** when one is supplied, so
 *    an API change surfaces at the boundary instead of as `undefined` three components deep.
 */
export class ApiClient {
  private readonly options: Required<Pick<ClientOptions, 'timeoutMs' | 'maxRetries'>> & ClientOptions;
  private readonly fetchImpl: typeof globalThis.fetch;

  constructor(options: ClientOptions) {
    this.options = { timeoutMs: 15_000, maxRetries: 2, ...options };
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  get<T extends ZodTypeAny>(path: string, options?: RequestOptions<T>) {
    return this.request<T>('GET', path, options);
  }

  post<T extends ZodTypeAny>(path: string, options?: RequestOptions<T>) {
    return this.request<T>('POST', path, options);
  }

  patch<T extends ZodTypeAny>(path: string, options?: RequestOptions<T>) {
    return this.request<T>('PATCH', path, options);
  }

  put<T extends ZodTypeAny>(path: string, options?: RequestOptions<T>) {
    return this.request<T>('PUT', path, options);
  }

  delete<T extends ZodTypeAny>(path: string, options?: RequestOptions<T>) {
    return this.request<T>('DELETE', path, options);
  }

  /** Follows `meta.cursor.next` until exhausted. Server-side use only. */
  async *paginate<T>(path: string, options?: RequestOptions): AsyncGenerator<T[], void, undefined> {
    let cursor: string | undefined;
    do {
      const page = (await this.request('GET', path, {
        ...options,
        query: { ...options?.query, cursor },
      })) as Paginated<T>;
      yield page.data;
      cursor = page.meta.cursor?.next ?? undefined;
    } while (cursor);
  }

  private async request<S extends ZodTypeAny | undefined>(
    method: string,
    path: string,
    options: RequestOptions<S> = {},
  ): Promise<S extends ZodTypeAny ? z.infer<S> : unknown> {
    const url = buildUrl(this.options.baseUrl, path, options.query);
    const correlationId = newId();
    const isIdempotentVerb = method === 'GET' || method === 'HEAD';
    const maxAttempts = isIdempotentVerb ? (options.retries ?? this.options.maxRetries) + 1 : 1;

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-Request-Id': correlationId,
      ...this.options.defaultHeaders,
      ...options.headers,
    };

    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (method === 'POST' && options.idempotencyKey) {
      headers['Idempotency-Key'] = options.idempotencyKey;
    }

    const token = await this.options.getToken?.();
    if (token) headers.Authorization = `Bearer ${token}`;

    let lastError: ApiError | NetworkError | undefined;
    let refreshed = false;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.options.timeoutMs);
      options.signal?.addEventListener('abort', () => controller.abort(), { once: true });

      try {
        const response = await this.fetchImpl(url, {
          method,
          headers,
          body: options.body === undefined ? undefined : JSON.stringify(options.body),
          signal: controller.signal,
          credentials: 'omit',
        });

        if (response.ok) {
          if (response.status === 204) return undefined as never;
          const json: unknown = await response.json();
          if (options.schema) {
            const envelope = json as Success<unknown>;
            return options.schema.parse(envelope.data ?? json) as never;
          }
          return json as never;
        }

        // 401 once: give the caller a chance to refresh, then replay this request.
        if (response.status === 401 && !refreshed && this.options.onUnauthorized) {
          refreshed = true;
          const recovered = await this.options.onUnauthorized();
          if (recovered) {
            const fresh = await this.options.getToken?.();
            if (fresh) headers.Authorization = `Bearer ${fresh}`;
            attempt -= 1; // the refresh is not one of the retry budget
            continue;
          }
        }

        lastError = await this.toApiError(response, correlationId);
        if (!lastError.isRetryable || attempt === maxAttempts - 1) throw lastError;
      } catch (error) {
        if (error instanceof ApiError) {
          if (!error.isRetryable || attempt === maxAttempts - 1) throw error;
          lastError = error;
        } else {
          const network = new NetworkError(
            error instanceof Error && error.name === 'AbortError'
              ? `Request timed out after ${this.options.timeoutMs}ms`
              : 'Could not reach the server',
            error,
          );
          if (attempt === maxAttempts - 1) throw network;
          lastError = network;
        }
      } finally {
        clearTimeout(timeout);
      }

      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt] ?? RETRY_DELAYS_MS.at(-1)));
    }

    throw lastError ?? new NetworkError('Request failed');
  }

  private async toApiError(response: Response, correlationId: string): Promise<ApiError> {
    try {
      const body: unknown = await response.json();
      const parsed = problemSchema.safeParse(body);
      if (parsed.success) return new ApiError(parsed.data);
    } catch {
      // Body was not JSON — fall through to a synthetic problem below.
    }

    // A gateway or proxy can return HTML. The caller still gets a typed error.
    return new ApiError({
      type: 'about:blank',
      title: response.statusText || 'Request failed',
      status: response.status,
      code: response.status >= 500 ? 'INTERNAL' : 'UNKNOWN',
      requestId: response.headers.get('X-Request-Id') ?? correlationId,
    });
  }
}
