/**
 * PRD §14.1 — API response envelope.
 *
 * Every successful response: `{ "data": ..., "meta": { "requestId": "req_..." } }`
 * Every error response:      `{ "error": { "code", "message", "fieldErrors" }, "meta": { "requestId": "req_..." } }`
 */
import type { RequestId } from './common.js';

/** Metadata attached to every response. */
export interface ApiMeta {
    /** Correlation id for this request (`req_<random>`). */
    requestId: RequestId;
}

/** Field-level validation errors: `{ fieldName: "message" }`. */
export type FieldErrors = Record<string, string>;

/** PRD error codes mapped from AppError (see `packages/utils/src/errors.ts`). */
export type ApiErrorCode =
    | 'VALIDATION_ERROR'
    | 'UNAUTHENTICATED'
    | 'FORBIDDEN'
    | 'PIN_LOCKED'
    | 'NOT_FOUND'
    | 'IDEMPOTENCY_CONFLICT'
    | 'IDEMPOTENCY_IN_PROGRESS'
    | 'STATE_CONFLICT'
    | 'INSUFFICIENT_FUNDS'
    | 'INVALID_PIN'
    | 'RATE_LIMITED'
    | 'SERVICE_UNAVAILABLE'
    | 'INTERNAL_ERROR';

/** Successful response body. */
export interface ApiSuccess<T> {
    data: T;
    meta: ApiMeta;
}

/** Error response body. */
export interface ApiError {
    error: {
        /** PRD error code (e.g. `VALIDATION_ERROR`). */
        code: ApiErrorCode | string;
        /** Human-readable message. */
        message: string;
        /** Field-level errors for 400 VALIDATION_ERROR responses. */
        fieldErrors?: FieldErrors;
    };
    meta: ApiMeta;
}

/** Cursor pagination metadata. */
export interface PageInfo {
    /** Opaque cursor for the next page, if any. */
    nextCursor: string | null;
    /** Whether another page exists after this one. */
    hasMore: boolean;
    /** Total count when the caller asked for it (optional; may be null). */
    total?: number | null;
}

/** Paginated list response body. */
export interface PaginatedEnvelope<T> {
    data: T[];
    meta: ApiMeta & {
        pagination: PageInfo;
    };
}

/** Health check payload (live). */
export interface LiveHealthData {
    status: 'ok';
    uptime: number;
}

/** Health check payload (ready). */
export interface ReadyHealthData {
    status: 'ready';
    checks: {
        database: 'ok' | 'unavailable';
        redis: 'ok' | 'degraded' | 'unavailable';
    };
}
