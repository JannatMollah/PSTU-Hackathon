/**
 * Idempotency fingerprinting.
 *
 * A canonical SHA-256 fingerprint of the operation inputs is stored against the
 * caller's `Idempotency-Key` (PRD §12.1, §12.3). On a retry with the same key
 * the fingerprints are compared: identical → return the original result,
 * different → `IDEMPOTENCY_CONFLICT`.
 *
 * IMPORTANT: the canonical form is built from an explicit whitelist of fields
 * and NEVER includes the PIN (or any other secret). Passing extra properties
 * (e.g. `pin`) to `fingerprintOperation` is harmless because the canonical
 * serializer only reads the whitelisted fields.
 *
 * Part 1 of the implementation roadmap: `packages/utils/src/idempotency.ts`.
 */
import { createHash } from 'node:crypto';

/** Canonical fields that define an idempotent operation (PRD §12.3). */
export interface CanonicalOperationInput {
    /** Logical operation name, e.g. `transfer` or `money_request.accept`. */
    operation: string;
    /** API route, e.g. `/api/v1/transfers`. */
    route: string;
    /** Actor (user) id that initiated the operation. */
    userId: string;
    /** Counterparty wallet/user id (transfers) — optional per operation. */
    recipientId?: string | null;
    /** Public money-request reference (accept/decline) — optional. */
    requestId?: string | null;
    /** ISO 4217 currency code, e.g. `BDT`. */
    currency: string;
    /** Amount in integer poisha (bigint or decimal string). */
    amountPoisha: bigint | string;
    /** Free-form note, if any. */
    note?: string | null;
}

/**
 * Serialize the canonical operation into a stable JSON string.
 *
 * Keys are emitted in a fixed order and absent/undefined fields are normalized
 * to `null`, so structurally equal inputs always produce byte-identical output
 * regardless of property insertion order or `undefined` vs missing.
 */
export function canonicalizeOperation(input: CanonicalOperationInput): string {
    return JSON.stringify({
        operation: input.operation,
        route: input.route,
        userId: input.userId,
        recipientId: input.recipientId ?? null,
        requestId: input.requestId ?? null,
        currency: input.currency,
        amountPoisha:
            typeof input.amountPoisha === 'bigint'
                ? input.amountPoisha.toString()
                : input.amountPoisha,
        note: input.note ?? null,
    });
}

/**
 * Compute the SHA-256 fingerprint (hex) of a canonicalized operation.
 *
 * Only the whitelisted fields in `CanonicalOperationInput` are hashed — a PIN
 * (or any other property) passed alongside is excluded by construction.
 */
export function fingerprintOperation(input: CanonicalOperationInput): string {
    return createHash('sha256')
        .update(canonicalizeOperation(input))
        .digest('hex');
}
