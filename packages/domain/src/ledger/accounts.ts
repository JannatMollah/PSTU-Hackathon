/**
 * Ledger Account Codes and Utilities (PRD §10, Part 3 §3.3).
 */
import type { Prisma, LedgerAccount } from '@repo/database';
import { Errors } from '@repo/utils';

export enum AccountCode {
  WALLET_LIABILITY = 'WALLET_LIABILITY',
  DEMO_FUNDING_EQUITY = 'DEMO_FUNDING_EQUITY',
}

/**
 * Returns the deterministic ledger account code for a user's liability account.
 */
export function getWalletLiabilityAccountCode(userId: string, currency = 'BDT'): string {
  return `WALLET_LIABILITY_${userId}_${currency}`;
}

/**
 * Returns the deterministic ledger account code for the system demo funding account.
 */
export function getDemoFundingAccountCode(currency = 'BDT'): string {
  return `DEMO_FUNDING_EQUITY_${currency}`;
}

/**
 * Resolves the WALLET_LIABILITY ledger account for a user.
 */
export async function getWalletLiabilityAccount(
  tx: Prisma.TransactionClient,
  userId: string,
  currency = 'BDT',
): Promise<LedgerAccount> {
  const code = getWalletLiabilityAccountCode(userId, currency);
  const account = await tx.ledgerAccount.findUnique({
    where: { code },
  });

  if (!account || account.status !== 'ACTIVE') {
    throw Errors.notFound(`Active WALLET_LIABILITY ledger account for user ${userId} was not found.`);
  }

  return account;
}

/**
 * Resolves the DEMO_FUNDING_EQUITY system ledger account.
 */
export async function getDemoFundingEquityAccount(
  tx: Prisma.TransactionClient,
  currency = 'BDT',
): Promise<LedgerAccount> {
  const systemAccount = await tx.systemAccount.findUnique({
    where: {
      purpose_currency: {
        purpose: 'DEMO_FUNDING',
        currency,
      },
    },
    include: {
      ledgerAccount: true,
    },
  });

  if (!systemAccount || systemAccount.status !== 'ACTIVE' || !systemAccount.ledgerAccount) {
    throw Errors.internal('Active DEMO_FUNDING system ledger account was not found.');
  }

  return systemAccount.ledgerAccount;
}
