/**
 * Shared primitive domain types for Demo Digital Wallet.
 *
 * Money is always represented as integer poisha in a `bigint` internally and
 * as a decimal string over the API. Never use JS `Number` for money
 * arithmetic (PRD §8.2).
 */

/** Amount in integer poisha (1 BDT = 100 poisha). Internal money type. */
export type Poisha = bigint;

/**
 * Money as a decimal string over the API, e.g. `"10050"` = 100.50 BDT.
 * Always a non-negative integer string; validated by `moneyStringSchema`.
 */
export type MoneyString = string;

/**
 * Idempotency key sent by the client (`Idempotency-Key` header).
 * A UUID v4/v7 string; scoped to `(user_id, operation, key)`.
 */
export type IdempotencyKey = string;

/** Opaque cursor for cursor-based pagination (PRD §14.5). */
export type Cursor = string;

/**
 * Public reference for a financial transaction or money request.
 * Format `TXN-<ULID26>` / `REQ-<ULID26>` where ULID26 uses the Crockford
 * base32 alphabet (0-9A-HJKMNP-TV-Z, excludes I/L/O/U).
 */
export type PublicReference = string;

/** Internal correlation/request id (`req_<random>`). */
export type RequestId = string;

/** ISO-8601 timestamp string. */
export type IsoDateTime = string;

/** Supported currencies (only BDT for MVP). */
export type Currency = 'BDT';
