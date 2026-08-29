/**
 * Wallet Factory for Demo Digital Wallet (PRD §7.1, §10.1).
 *
 * Creates the WALLET_LIABILITY ledger account and wallet projection for a user.
 */

import type { Prisma, Wallet, LedgerAccount } from '@repo/database';

export interface CreateWalletResult {
  wallet: Wallet;
  ledgerAccount: LedgerAccount;
}

/**
 * Creates a WALLET_LIABILITY ledger account and associated wallet for a user.
 *
 * Must be called within an active database transaction.
 */
export async function createWalletForUser(
  tx: Prisma.TransactionClient,
  userId: string,
  currency = 'BDT',
): Promise<CreateWalletResult> {
  const accountCode = `WALLET_LIABILITY_${userId}_${currency}`;

  // 1. Create WALLET_LIABILITY ledger account
  const ledgerAccount = await tx.ledgerAccount.create({
    data: {
      ownerUserId: userId,
      code: accountCode,
      type: 'WALLET_LIABILITY',
      currency,
      status: 'ACTIVE',
    },
  });

  // 2. Create the wallet projection record
  const wallet = await tx.wallet.create({
    data: {
      userId,
      currency,
      availableBalancePoisha: 0n,
      status: 'ACTIVE',
      ledgerAccountId: ledgerAccount.id,
      version: 0n,
    },
  });

  return { wallet, ledgerAccount };
}
