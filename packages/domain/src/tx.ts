/**
 * Shared transaction helper / ledger primitives for Demo Digital Wallet.
 *
 * Part 1 (roadmap item 8): this file is the "shared transaction helper" that
 * `packages/database/src/transaction.ts` references ("See
 * `packages/domain/src/tx.ts` for the ledger primitives"). Later parts add
 * dedicated services under `packages/domain/src/{ledger,wallet,transfer,
 * money-request,idempotency,history}/...`; every one of them composes these
 * primitives inside a `withTx(...)` callback.
 *
 * Locking rules (PRD §11.1):
 *   - Lock every materialized wallet row whose balance will change via
 *     `SELECT ... FOR UPDATE` on the primary key.
 *   - Acquire all wallet locks in ascending stable wallet-id order — NEVER
 *     sender-first — to avoid deadlocks between concurrent transfers.
 *   - When a money request is involved, lock the `money_requests` row FIRST,
 *     then the wallets in ascending order.
 *   - Verify the payer's available balance only AFTER all locks are held.
 *   - Hold locks for the shortest possible period: no Redis/BullMQ/network I/O
 *     inside the financial transaction.
 *
 * Prisma note: raw SQL is always parameterized via `Prisma.sql` / `Prisma.join`
 * (untrusted values are never string-interpolated), and UUID parameters are
 * cast explicitly (`::uuid`) so PostgreSQL resolves the comparison types.
 */
import { Prisma } from '@prisma/client';
import type { LedgerSide, MoneyRequestStatus, WalletStatus } from '@repo/database';
import { Errors } from '@repo/utils';

/**
 * Wallet row as locked by `lockWalletsForUpdate`.
 *
 * Column names follow the raw SQL result shape (snake_case). `availableBalancePoisha`
 * and `version` are PostgreSQL `BIGINT` (returned as JavaScript `bigint`).
 */
export interface WalletLockedRow {
    id: string;
    userId: string;
    currency: string;
    availableBalancePoisha: bigint;
    status: WalletStatus;
    version: bigint;
    ledgerAccountId: string;
}

/**
 * Money request row as locked by `lockMoneyRequestForUpdate`.
 */
export interface MoneyRequestLockedRow {
    id: string;
    reference: string;
    requesterUserId: string;
    payerUserId: string;
    amountPoisha: bigint;
    currency: string;
    note: string | null;
    status: MoneyRequestStatus;
    expiresAt: Date;
    resolvedAt: Date | null;
    acceptedTransactionId: string | null;
}

/**
 * One ledger entry to be posted (PRD §10.2 — each entry has exactly one side
 * and a positive amount; a transaction's entries must balance).
 */
export interface LedgerEntryInput {
    ledgerAccountId: string;
    side: LedgerSide;
    amountPoisha: bigint;
}

/**
 * Sort wallet ids into ascending stable order (PRD §11.1).
 *
 * Duplicates are removed and the result is sorted by byte order (locale- and
 * case-independent) so concurrent transfers always acquire wallet locks in the
 * same global order and never deadlock.
 */
export function sortWalletIdsForLocking(walletIds: Iterable<string>): string[] {
    return [...new Set(walletIds)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Lock every materialized wallet row whose balance will change.
 *
 * Runs `SELECT ... FOR UPDATE` on the `wallets` primary key with the ids sorted
 * into ascending stable order, so lock acquisition always happens in the same
 * global order (PRD §11.1 — never sender-first).
 *
 * @param tx        active `withTx` transaction client
 * @param walletIds wallet ids to lock (may include duplicates; deduplicated)
 * @param opts.requireActive when true, rejects any non-`ACTIVE` wallet with
 *                           `409 STATE_CONFLICT`
 * @throws `404 NOT_FOUND` if any wallet id does not exist
 * @throws `409 STATE_CONFLICT` when `requireActive` and a wallet is FROZEN/CLOSED
 */
export async function lockWalletsForUpdate(
    tx: Prisma.TransactionClient,
    walletIds: readonly string[],
    opts?: { requireActive?: boolean },
): Promise<WalletLockedRow[]> {
    const ids = sortWalletIdsForLocking(walletIds);
    if (ids.length === 0) {
        throw Errors.internal('lockWalletsForUpdate requires at least one wallet id.');
    }

    const rows = await tx.$queryRaw<WalletLockedRow[]>`
    SELECT
      id,
      user_id AS "userId",
      currency,
      available_balance_poisha AS "availableBalancePoisha",
      status,
      version,
      ledger_account_id AS "ledgerAccountId"
    FROM wallets
    WHERE id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
    ORDER BY id
    FOR UPDATE
  `;

    if (rows.length !== ids.length) {
        const found = new Set(rows.map((row) => row.id));
        const missing = ids.filter((id) => !found.has(id));
        throw Errors.notFound(`Wallet(s) not found: ${missing.join(', ')}`);
    }

    if (opts?.requireActive) {
        const inactive = rows.filter((row) => row.status !== 'ACTIVE');
        if (inactive.length > 0) {
            throw Errors.stateConflict(
                `Wallet(s) not active: ${inactive.map((row) => row.id).join(', ')}`,
            );
        }
    }

    return rows;
}

/**
 * Convenience wrapper that locks a single wallet row (see
 * `lockWalletsForUpdate` for locking semantics and error behavior).
 */
export async function lockWalletForUpdate(
    tx: Prisma.TransactionClient,
    walletId: string,
    opts?: { requireActive?: boolean },
): Promise<WalletLockedRow> {
    const [row] = await lockWalletsForUpdate(tx, [walletId], opts);
    return row as WalletLockedRow;
}

/**
 * Lock a money request row with `SELECT ... FOR UPDATE`.
 *
 * Per PRD §11.1 a request acceptance must lock the `money_requests` row FIRST,
 * before any wallet locks, then wallets in ascending order.
 *
 * @throws `404 NOT_FOUND` if no money request exists with that id
 */
export async function lockMoneyRequestForUpdate(
    tx: Prisma.TransactionClient,
    moneyRequestId: string,
): Promise<MoneyRequestLockedRow> {
    const rows = await tx.$queryRaw<MoneyRequestLockedRow[]>`
    SELECT
      id,
      reference,
      requester_user_id AS "requesterUserId",
      payer_user_id AS "payerUserId",
      amount_poisha AS "amountPoisha",
      currency,
      note,
      status,
      expires_at AS "expiresAt",
      resolved_at AS "resolvedAt",
      accepted_transaction_id AS "acceptedTransactionId"
    FROM money_requests
    WHERE id = ${moneyRequestId}::uuid
    FOR UPDATE
  `;

    if (rows.length === 0) {
        throw Errors.notFound('Money request not found.');
    }

    return rows[0] as MoneyRequestLockedRow;
}

/**
 * Verify the payer's available balance only AFTER all locks are held
 * (PRD §11.1). Also rejects non-`ACTIVE` wallets.
 *
 * @throws `409 STATE_CONFLICT` when the wallet is not `ACTIVE`
 * @throws `422 INSUFFICIENT_FUNDS` when the available balance is insufficient
 */
export function assertWalletCanDebit(wallet: WalletLockedRow, amountPoisha: bigint): void {
    if (wallet.status !== 'ACTIVE') {
        throw Errors.stateConflict(`Wallet ${wallet.id} is not active (status: ${wallet.status}).`);
    }
    if (wallet.availableBalancePoisha < amountPoisha) {
        throw Errors.insufficientFunds();
    }
}

/**
 * Guard for positive amounts (min 1 poisha, PRD §8.2). Money strings are
 * validated as non-negative at the API layer; positivity is enforced here at
 * the service layer.
 *
 * @throws `400 VALIDATION_ERROR` when `amountPoisha <= 0`
 */
export function assertPositiveAmount(amountPoisha: bigint): void {
    if (amountPoisha <= 0n) {
        throw Errors.validation('Amount must be positive (min 1 poisha).');
    }
}

/**
 * Assert that a set of ledger entries is balanced (PRD §10.2):
 * `SUM(DEBIT.amount) = SUM(CREDIT.amount)` and every amount is positive.
 *
 * The DB enforces the same invariant via the deferred
 * `ledger_entries_balance_check` trigger; this is the fast pre-flight check.
 *
 * @throws `400 VALIDATION_ERROR` for non-positive or invalid-side entries
 * @throws `500 INTERNAL_ERROR` when debits and credits do not balance
 */
export function assertBalancedEntries(entries: readonly LedgerEntryInput[]): void {
    let debitTotal = 0n;
    let creditTotal = 0n;
    for (const entry of entries) {
        if (entry.amountPoisha <= 0n) {
            throw Errors.validation('Ledger entry amounts must be positive (min 1 poisha).');
        }
        if (entry.side === 'DEBIT') {
            debitTotal += entry.amountPoisha;
        } else {
            creditTotal += entry.amountPoisha;
        }
    }
    if (debitTotal !== creditTotal) {
        throw Errors.internal('Ledger entries are not balanced (debits do not equal credits).');
    }
}
