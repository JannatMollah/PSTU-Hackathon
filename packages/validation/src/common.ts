/**
 * Shared validation schemas for Demo Digital Wallet.
 *
 * PART 1: money string, idempotency key, note, cursor pagination.
 */
import { z } from 'zod';

/** Minimum amount (poisha) permitted for a single MVP operation (PRD §8.2). */
export const MIN_AMOUNT_POISHA = 1n;

/** Maximum amount (poisha) permitted for a single MVP operation (PRD §8.2). */
export const MAX_AMOUNT_POISHA = 10_000_000n;

/**
 * Standard normalized email schema (lowercased, trimmed, length 3-320).
 */
export const emailSchema = z
    .string()
    .trim()
    .min(3, 'Email must be at least 3 characters')
    .max(320, 'Email must be at most 320 characters')
    .email('Invalid email address')
    .transform((v) => v.toLowerCase());


/**
 * Money as a non-negative integer string (poisha), e.g. `"10050"`.
 * The API never accepts floating-point / scientific notation values.
 */
export const moneyStringSchema = z
    .string()
    .regex(/^[0-9]+$/, 'amount must be a non-negative integer string (poisha)')
    .refine((v) => {
        try {
            return BigInt(v) <= MAX_AMOUNT_POISHA;
        } catch {
            return false;
        }
    }, 'amount exceeds max');

/**
 * Idempotency key sent via the `Idempotency-Key` header (PRD §12.1/§12.3).
 * UUID v4/v7 (hex + dashes), up to 128 chars.
 */
export const idempotencyKeySchema = z
    .string()
    .min(1)
    .max(128)
    .regex(/^[0-9a-fA-F-]{1,128}$/, 'invalid idempotency key');

/** Optional transfer/request note, trimmed, max 280 chars (PRD §8.2). */
export const noteSchema = z.string().trim().max(280).optional();

/** Public reference for a transaction/request: `TXN-` / `REQ-` + 26 Crockford base32 chars. */
export const publicReferenceSchema = z
    .string()
    .regex(/^(TXN|REQ)-[0-9A-HJKMNP-TV-Z]{26}$/, 'invalid public reference');

/** Internal request/correlation id: `req_<random>`. */
export const requestIdSchema = z.string().regex(/^req_[0-9a-zA-Z]{8,}$/, 'invalid request id');
