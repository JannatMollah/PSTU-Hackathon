/**
 * Interactive transaction helper with bounded retry on PostgreSQL
 * deadlock/serialization failures (Prisma error code `P2034`).
 *
 * PRD §9.2 atomic transfer procedure: all financial mutations run inside a
 * single `prisma.$transaction` with row locks (`SELECT ... FOR UPDATE` via
 * `tx.$queryRaw`), `ReadCommitted` isolation (PostgreSQL default) and a
 * statement timeout. See `packages/domain/src/tx.ts` for the ledger primitives.
 *
 * Part 1 of the implementation roadmap: `packages/database/src/transaction.ts`.
 */
import { Prisma } from '@prisma/client';
import { prisma } from './index.js';

/** Prisma error code for deadlock detected / could not serialize access. */
const PRISMA_DEADLOCK_CODE = 'P2034';

/** Default maximum retry attempts for P2034 (bounded). */
const DEFAULT_MAX_RETRIES = 3;

/** Base backoff delay in milliseconds (first retry waits ~25ms). */
const BASE_BACKOFF_MS = 25;

/** Upper bound per attempt in milliseconds (~200ms max) to keep latency sane. */
const MAX_BACKOFF_MS = 200;

/** Statement timeout applied to each interactive transaction (ms). */
const TRANSACTION_TIMEOUT_MS = 5_000;

function isDeadlockError(error: unknown): boolean {
    if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: unknown }).code === PRISMA_DEADLOCK_CODE
    ) {
        return true;
    }
    // Prisma may wrap the raw driver error; check nested `meta`.
    if (
        typeof error === 'object' &&
        error !== null &&
        'meta' in error &&
        (error as { meta?: { code?: unknown } }).meta?.code === PRISMA_DEADLOCK_CODE
    ) {
        return true;
    }
    return false;
}

/** Add small random jitter (±40%) to the backoff delay. */
function jitter(delayMs: number): number {
    const spread = Math.round(delayMs * 0.4);
    return Math.max(1, delayMs - spread + Math.round(Math.random() * spread * 2));
}

/**
 * Sleep helper (keeps a consistent timer in the test runner too).
 */
function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
        setTimeout(resolve, ms);
    });
}

export interface WithTxOptions {
    /** Max P2034 retry attempts (default 3). */
    maxRetries?: number;
    /** Human-readable label for structured logs (no PIN/secret data). */
    label?: string;
    /** PostgreSQL isolation level (default `ReadCommitted`). */
    isolationLevel?: Prisma.TransactionIsolationLevel;
    /** Statement timeout for the transaction (default 5000ms). */
    timeoutMs?: number;
}

/**
 * Run `fn` inside an interactive transaction with a bounded P2034 retry loop.
 *
 * On a deadlock/serialization failure the whole transaction rolls back and is
 * retried with exponential backoff + jitter. All other errors propagate
 * immediately (no retry).
 *
 * @example
 * ```ts
 * const result = await withTx(async (tx) => {
 *   // ... perform locked reads + writes ...
 *   return { ok: true };
 * }, { label: 'transfer' });
 * ```
 */
export async function withTx<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
    opts?: WithTxOptions,
): Promise<T> {
    const maxRetries = opts?.maxRetries ?? DEFAULT_MAX_RETRIES;
    const label = opts?.label ?? 'transaction';
    const isolationLevel =
        opts?.isolationLevel ?? Prisma.TransactionIsolationLevel.ReadCommitted;
    const timeoutMs = opts?.timeoutMs ?? TRANSACTION_TIMEOUT_MS;

    let attempt = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
        attempt += 1;
        try {
            return await prisma.$transaction(fn, {
                isolationLevel,
                timeout: timeoutMs,
                maxWait: timeoutMs,
            });
        } catch (error) {
            if (!isDeadlockError(error) || attempt > maxRetries) {
                throw error;
            }
            const delayMs = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** (attempt - 1));
            console.warn(
                JSON.stringify({
                    level: 'warn',
                    msg: 'transaction retry after P2034',
                    label,
                    attempt,
                    maxRetries,
                    delayMs: jitter(delayMs),
                }),
            );
            await sleep(jitter(delayMs));
        }
    }
}
