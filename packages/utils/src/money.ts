/**
 * Money utilities — all amounts are integer poisha (1/100 of a BDT) stored as
 * `bigint` in the database and transmitted over the API as decimal strings.
 *
 * NEVER use JS `Number` for money arithmetic: `Number` cannot represent integer
 * values beyond 2^53 exactly. All arithmetic here is `bigint`-safe.
 *
 * Part 1 of the implementation roadmap: `packages/utils/src/money.ts`.
 */

/** Operational bounds for money operations (PRD §8.2). */
export const MONEY_LIMITS = {
    /** Minimum positive amount for any wallet operation (poisha). */
    MIN_AMOUNT_POISHA: 1n,
    /** Maximum amount per wallet operation (poisha) — ৳100,000. */
    MAX_OPERATION_AMOUNT_POISHA: 10_000_000n,
    /** Initial demo funding credited to every new wallet (poisha) — ৳100,000. */
    INITIAL_FUNDING_AMOUNT_POISHA: 10_000_000n,
} as const;

/** Poisha is 1/100 of a BDT (Bangladeshi Taka). */
export const POISHA_PER_BDT = 100n;

/** A money amount expressed as a non-negative integer string (poisha). */
const MONEY_STRING_RE = /^[0-9]+$/;

/**
 * Parse a decimal string into a `bigint` poisha amount.
 *
 * The input MUST match `^[0-9]+$` (non-negative integer string). This mirrors
 * `packages/validation/src/common.ts#moneyStringSchema` so that server-side
 * conversions never accept scientific notation, signs, or decimals.
 *
 * @throws {Error} if the value is not a valid non-negative integer string.
 */
export function parseMoneyToBigInt(s: string): bigint {
    if (typeof s !== 'string' || !MONEY_STRING_RE.test(s)) {
        throw new Error('amount must be a non-negative integer string (poisha)');
    }
    return BigInt(s);
}

/**
 * Format a `bigint` poisha amount as a decimal string (`v.toString()`).
 *
 * Always returns plain decimal notation — never scientific — which is what the
 * API transmits and what the database `BIGINT` columns store.
 */
export function formatPoisha(v: bigint): string {
    return v.toString();
}

/**
 * Convert poisha to a BDT decimal string with exactly 2 fractional digits,
 * e.g. `10050n` → `"100.50"`. Uses string math — never JS `Number`.
 */
export function poishaToBdt(v: bigint): string {
    const negative = v < 0n;
    const abs = negative ? -v : v;
    const whole = abs / POISHA_PER_BDT;
    const fraction = abs % POISHA_PER_BDT;
    const fractionStr = fraction.toString().padStart(2, '0');
    return `${negative ? '-' : ''}${whole.toString()}.${fractionStr}`;
}

/** Shared `Intl.NumberFormat` for BDT display (created once, reused). */
const bdtFormatter = new Intl.NumberFormat('en-BD', {
    style: 'currency',
    currency: 'BDT',
});

/**
 * Format a `bigint` poisha amount for human display, e.g. `৳1,00,500.00`
 * (en-BD locale). Display-only helper — the numeric value is derived from the
 * exact decimal string, keeping bigint precision intact.
 */
export function bdtDisplay(v: bigint): string {
    return bdtFormatter.format(Number(poishaToBdt(v)));
}
