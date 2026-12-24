import type { ErrorCode, Problem } from '@akechi/contracts';

/**
 * One error type for every failure the API can produce.
 *
 * Callers switch on `code`, never on message text — messages are user-facing copy and
 * will change. `requestId` is carried so a support ticket can be traced to a log line.
 */
export class ApiError extends Error {
  readonly status: number;
  // `string & {}` rather than plain `string`: a bare union with string collapses to
  // string and loses autocomplete on the known codes, while still accepting a code
  // this SDK version has not heard of yet.
  readonly code: ErrorCode | (string & {});
  readonly requestId: string;
  readonly detail?: string;
  readonly fieldErrors: Array<{ field: string; message: string }>;

  constructor(problem: Problem) {
    super(problem.title);
    this.name = 'ApiError';
    this.status = problem.status;
    this.code = problem.code;
    this.requestId = problem.requestId;
    this.detail = problem.detail;
    this.fieldErrors = problem.errors ?? [];
  }

  get isAuthError(): boolean {
    return this.status === 401;
  }

  get isPermissionError(): boolean {
    return this.status === 403;
  }

  get isValidationError(): boolean {
    return this.status === 422;
  }

  /** 5xx and 429 are worth retrying; a 400 will fail identically forever. */
  get isRetryable(): boolean {
    return this.status >= 500 || this.status === 429;
  }

  /** Field errors keyed for a form library. */
  toFieldErrors(): Record<string, string> {
    return Object.fromEntries(this.fieldErrors.map((e) => [e.field, e.message]));
  }
}

/** The request never reached the API — offline, DNS, TLS, timeout. */
export class NetworkError extends Error {
  // `cause` exists on Error in ES2022; this narrows it rather than introducing it.
  override readonly cause?: unknown;

  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = 'NetworkError';
    this.cause = cause;
  }

  get isRetryable(): boolean {
    return true;
  }
}
