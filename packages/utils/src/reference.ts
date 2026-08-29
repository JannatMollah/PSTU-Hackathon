/**
 * Reference / id generator utilities.
 *
 * Public transaction & money-request references use a ULID-shaped value encoded
 * with the Crockford base32 alphabet (`0-9A-HJKMNP-TV-Z`, excludes I/L/O/U):
 *   - `TXN-<26 chars>` for financial transactions
 *   - `REQ-<26 chars>` for money requests
 *
 * Internal request correlation ids use `req_<hex>`.
 *
 * Part 1 of the implementation roadmap: `packages/utils/src/reference.ts`.
 */
import { randomBytes } from 'node:crypto';

/** Crockford base32 alphabet (no I, L, O, U). */
export const PUBLIC_REFERENCE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Regex a public transaction reference must match (DB constraint parity). */
export const TXN_REFERENCE_RE = /^TXN-[0-9A-HJKMNP-TV-Z]{26}$/;

/** Regex a public money-request reference must match (DB constraint parity). */
export const REQ_REFERENCE_RE = /^REQ-[0-9A-HJKMNP-TV-Z]{26}$/;

/** Regex a request correlation id must match. */
export const REQUEST_ID_RE = /^req_[0-9a-zA-Z]{8,}$/;

const TIME_CHARS = 10; // 48-bit millisecond timestamp → 10 base32 chars
const RANDOM_CHARS = 16; // 80 random bits → 16 base32 chars
const TOTAL_CHARS = TIME_CHARS + RANDOM_CHARS; // 26 — matches DB CHECK/constraints

/** Encode the low 48 bits of a millisecond timestamp as 10 Crockford chars. */
function encodeTime(now: number): string {
    let value = BigInt(now);
    let out = '';
    for (let i = 0; i < TIME_CHARS; i += 1) {
        out = PUBLIC_REFERENCE_ALPHABET[Number(value % 32n)]! + out;
        value /= 32n;
    }
    return out;
}

/** Encode 80 bits of CSPRNG entropy as 16 Crockford chars. */
function encodeRandom(): string {
    const bytes = randomBytes(10); // 10 bytes = 80 bits
    let value = 0n;
    for (const byte of bytes) {
        value = (value << 8n) | BigInt(byte);
    }
    let out = '';
    for (let i = 0; i < RANDOM_CHARS; i += 1) {
        out = PUBLIC_REFERENCE_ALPHABET[Number(value & 31n)]! + out;
        value >>= 5n;
    }
    return out;
}

/**
 * Generate a public reference: `${prefix}-${ulid26()}`.
 *
 * The 26-character suffix is a ULID-shaped value (10 char timestamp + 16 char
 * CSPRNG entropy) using the Crockford base32 alphabet, so it matches
 * `^TXN-[0-9A-HJKMNP-TV-Z]{26}$` / `^REQ-[0-9A-HJKMNP-TV-Z]{26}$` and is
 * sortable by time.
 */
export function generatePublicReference(prefix: 'TXN' | 'REQ'): string {
    return `${prefix}-${encodeTime(Date.now())}${encodeRandom()}`;
}

/**
 * Generate a request correlation id: `req_<24 hex chars>`.
 *
 * Matches `/^req_[0-9a-zA-Z]{8,}$/` (see `packages/validation/src/common.ts`).
 */
export function generateRequestId(): string {
    return `req_${randomBytes(12).toString('hex')}`;
}
