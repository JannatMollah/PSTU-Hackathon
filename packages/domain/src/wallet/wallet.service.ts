/**
 * Wallet Domain Service (PRD §11.1, §14.4, Part 3 §3.2, §3.6.2).
 *
 * Implements wallet reads, deterministic row locking in ascending wallet ID order,
 * post-lock balance validation, and balance updates.
 */
import { Prisma } from '@prisma/client';
import type { Wallet, LedgerAccount } from '@repo/database';
import { prisma as defaultPrisma } from '@repo/database';
import { Errors } from '@repo/utils';
import { lockWalletsForUpdate, type WalletLockedRow, assertWalletCanDebit } from '../tx.js';

export interface WalletWithAccount extends Wallet {
  ledgerAccount: LedgerAccount;
}

export interface WalletBalanceUpdate {
  walletId: string;
  deltaPoisha: bigint; // positive = increment, negative = decrement
}

/**
 * Gets a user's active wallet and linked ledger account (read projection).
 */
export async function getWalletByUserId(
  userId: string,
  currency = 'BDT',
  client: Prisma.TransactionClient | typeof defaultPrisma = defaultPrisma,
): Promise<WalletWithAccount> {
  const wallet = await client.wallet.findFirst({
    where: {
      userId,
      currency,
    },
    include: {
      ledgerAccount: true,
    },
  });

  if (!wallet) {
    throw Errors.notFound(`Wallet for user ${userId} was not found.`);
  }

  return wallet;
}

/**
 * Deterministically locks wallet rows for a list of user IDs in ascending wallet ID order.
 *
 * Runs `SELECT ... FROM wallets WHERE user_id IN (...) ORDER BY id FOR UPDATE`.
 * This prevents deadlocks during concurrent multi-party transfers (PRD §11.1).
 */
export async function lockWalletsByUserIds(
  tx: Prisma.TransactionClient,
  userIds: readonly string[],
  opts?: { requireActive?: boolean },
): Promise<WalletLockedRow[]> {
  const uniqueUserIds = [...new Set(userIds)];
  if (uniqueUserIds.length === 0) {
    throw Errors.internal('lockWalletsByUserIds requires at least one user ID.');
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
    WHERE user_id IN (${Prisma.join(uniqueUserIds.map((id) => Prisma.sql`${id}::uuid`))})
    ORDER BY id ASC
    FOR UPDATE
  `;

  if (rows.length !== uniqueUserIds.length) {
    const foundUserIds = new Set(rows.map((r) => r.userId));
    const missing = uniqueUserIds.filter((id) => !foundUserIds.has(id));
    throw Errors.notFound(`Wallet(s) not found for user ID(s): ${missing.join(', ')}`);
  }

  if (opts?.requireActive) {
    const inactive = rows.filter((r) => r.status !== 'ACTIVE');
    if (inactive.length > 0) {
      throw Errors.stateConflict(
        `Wallet(s) not active for user(s): ${inactive.map((r) => r.userId).join(', ')}`,
      );
    }
  }

  return rows;
}

/**
 * Re-validates post-lock balance and active status of a payer wallet.
 */
export function assertSufficientBalance(wallet: WalletLockedRow, amountPoisha: bigint): void {
  assertWalletCanDebit(wallet, amountPoisha);
}

/**
 * Updates wallet projection balances and increments version within the active transaction.
 */
export async function updateWalletBalances(
  tx: Prisma.TransactionClient,
  updates: readonly WalletBalanceUpdate[],
): Promise<void> {
  for (const update of updates) {
    await tx.wallet.update({
      where: { id: update.walletId },
      data: {
        availableBalancePoisha: {
          increment: update.deltaPoisha,
        },
        version: {
          increment: 1n,
        },
      },
    });
  }
}
