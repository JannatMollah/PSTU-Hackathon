/**
 * Application error types + PRD §14.1 error envelope mapper.
 *
 * PRD error codes (mapped from HTTP status):
 *   - 400 VALIDATION_ERROR (with `fieldErrors`)
 *   - 401 UNAUTHENTICATED
 *   - 403 FORBIDDEN, 403 PIN_LOCKED
 *   - 404 NOT_FOUND
 *   - 409 IDEMPOTENCY_CONFLICT, 409 IDEMPOTENCY_IN_PROGRESS, 409 STATE_CONFLICT
 *   - 422 INSUFFICIENT_FUNDS, 422 INVALID_PIN
 *   - 429 RATE_LIMITED
 *   - 500 INTERNAL_ERROR
 *   - 503 SERVICE_UNAVAILABLE
 *
 * Part 1 of the implementation roadmap: extend `packages/utils/src/errors.ts`
 * with PRD codes + envelope mapper.
 */
import type { ApiError, ApiErrorCode, FieldErrors } from '@repo/types';

/** Default PRD code per HTTP status when a code is not supplied explicitly. */
const DEFAULT_CODE_BY_STATUS: Record<number, ApiErrorCode> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'STATE_CONFLICT',
  422: 'INVALID_PIN',
  429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR',
  503: 'SERVICE_UNAVAILABLE',
};

/**
 * Custom application error with HTTP status, PRD code and optional
 * field-level validation errors. Distinguishes operational errors (expected)
 * from programming errors (bugs) via `isOperational`.
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly isOperational: boolean;
  public readonly code: ApiErrorCode | string;
  public readonly fieldErrors?: FieldErrors;

  constructor(
    message: string,
    statusCode = 500,
    options?: {
      isOperational?: boolean;
      code?: ApiErrorCode | string;
      fieldErrors?: FieldErrors;
    },
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.isOperational = options?.isOperational ?? true;
    this.code = options?.code ?? DEFAULT_CODE_BY_STATUS[statusCode] ?? 'INTERNAL_ERROR';
    this.fieldErrors = options?.fieldErrors;

    // Maintains proper stack trace in V8
    Error.captureStackTrace(this, this.constructor);
  }
}

/** Type guard for `AppError`. */
export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/**
 * Factory functions for PRD-compliant errors.
 *
 * Kept API-compatible with the original `Errors` factory (badRequest,
 * unauthorized, forbidden, notFound, conflict, internal) while adding the full
 * PRD error-code set used across the API.
 */
export const Errors = {
  // --- 400 ---
  validation: (message = 'Validation failed', fieldErrors?: FieldErrors) =>
    new AppError(message, 400, { code: 'VALIDATION_ERROR', fieldErrors }),

  badRequest: (message = 'Bad Request') =>
    new AppError(message, 400, { code: 'VALIDATION_ERROR' }),

  // --- 401 ---
  unauthenticated: (message = 'Unauthenticated') =>
    new AppError(message, 401, { code: 'UNAUTHENTICATED' }),

  unauthorized: (message = 'Unauthenticated') =>
    new AppError(message, 401, { code: 'UNAUTHENTICATED' }),

  // --- 403 ---
  forbidden: (message = 'Forbidden') =>
    new AppError(message, 403, { code: 'FORBIDDEN' }),

  pinLocked: (message = 'PIN temporarily locked. Try again later.') =>
    new AppError(message, 403, { code: 'PIN_LOCKED' }),

  // --- 404 ---
  notFound: (message = 'Not found') =>
    new AppError(message, 404, { code: 'NOT_FOUND' }),

  // --- 409 ---
  idempotencyConflict: (message = 'Idempotency key conflict') =>
    new AppError(message, 409, { code: 'IDEMPOTENCY_CONFLICT' }),

  idempotencyInProgress: (message = 'Operation already in progress') =>
    new AppError(message, 409, { code: 'IDEMPOTENCY_IN_PROGRESS' }),

  stateConflict: (message = 'Resource state conflict') =>
    new AppError(message, 409, { code: 'STATE_CONFLICT' }),

  conflict: (message = 'Conflict') =>
    new AppError(message, 409, { code: 'STATE_CONFLICT' }),

  // --- 422 ---
  insufficientFunds: (message = 'The wallet does not have enough available balance.') =>
    new AppError(message, 422, { code: 'INSUFFICIENT_FUNDS' }),

  invalidPin: (message = 'The provided PIN is incorrect.') =>
    new AppError(message, 422, { code: 'INVALID_PIN' }),

  // --- 429 ---
  rateLimited: (message = 'Too many requests. Please try again later.') =>
    new AppError(message, 429, { code: 'RATE_LIMITED' }),

  // --- 500 / 503 ---
  internal: (message = 'Internal Server Error') =>
    new AppError(message, 500, { code: 'INTERNAL_ERROR', isOperational: false }),

  serviceUnavailable: (message = 'Service temporarily unavailable.') =>
    new AppError(message, 503, { code: 'SERVICE_UNAVAILABLE' }),
} as const;

/** Duck-typed Zod error (keeps `@repo/utils` free of a zod dependency). */
interface ZodIssueLike {
  path?: Array<string | number>;
  message: string;
}

interface ZodErrorLike {
  issues?: ZodIssueLike[];
}

function isZodErrorLike(error: unknown): error is ZodErrorLike {
  return (
    typeof error === 'object' &&
    error !== null &&
    'issues' in error &&
    Array.isArray((error as ZodErrorLike).issues)
  );
}

/** Convert a ZodError's issues into `{ field: message }` (first error per field). */
export function fieldErrorsFromZod(error: ZodErrorLike): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues ?? []) {
    const key = (issue.path ?? []).join('.') || 'root';
    if (!(key in out)) {
      out[key] = issue.message;
    }
  }
  return out;
}

/**
 * HTTP status for any thrown value (used by the Express error handler).
 */
export function httpStatusForError(error: unknown): number {
  if (isAppError(error)) return error.statusCode;
  if (isZodErrorLike(error)) return 400;
  return 500;
}

/**
 * Map any thrown value to a PRD §14.1 error envelope body.
 *
 * - `AppError` → its code/message/fieldErrors.
 * - Zod-shaped error → `400 VALIDATION_ERROR` with `fieldErrors`.
 * - Anything else → generic `500 INTERNAL_ERROR` (never leaks internals or
 *   stack traces; the real error is recorded in the structured log).
 */
export function toApiErrorBody(error: unknown, requestId: string): ApiError {
  if (isAppError(error)) {
    const fieldErrors =
      error.fieldErrors && Object.keys(error.fieldErrors).length > 0
        ? error.fieldErrors
        : undefined;
    return {
      error: {
        code: error.code,
        message: error.message,
        ...(fieldErrors ? { fieldErrors } : {}),
      },
      meta: { requestId },
    };
  }

  if (isZodErrorLike(error)) {
    return {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        fieldErrors: fieldErrorsFromZod(error),
      },
      meta: { requestId },
    };
  }

  return {
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Internal Server Error',
    },
    meta: { requestId },
  };
}
