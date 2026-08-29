/**
 * Initial Demo Funding Service (PRD §9.3, §10.3).
 *
 * Posts the deterministic exactly-once INITIAL_FUNDING transaction of 10,000,000 poisha (৳100,000)
 * from the DEMO_FUNDING_EQUITY account to the user's liability wallet.
 */

import type { Prisma, FinancialTransaction } from '@repo/database';
import { generatePublicReference, Errors } from '@repo/utils';
import { assertBalancedEntries, type LedgerEntryInput } from '../tx.js';

export const INITIAL_FUNDING_AMOUNT_POISHA = 10_000_000n; // 100,000.00 BDT

export interface PostInitialFundingParams {
  beneficiaryUserId: string;
  payeeWalletId: string;
  payeeLedgerAccountId: string;
  currency?: string;
  note?: string;
}

export interface InitialFundingResult {
  transaction: FinancialTransaction;
  reference: string;
  amountPoisha: bigint;
  currency: string;
}

/**
 * Posts the INITIAL_FUNDING financial transaction and balanced double-entry lines.
 *
 * Must be executed inside an active interactive transaction (`withTx`).
 */
export async function postInitialFunding(
  tx: Prisma.TransactionClient,
  params: PostInitialFundingParams,
): Promise<InitialFundingResult> {
  const currency = params.currency ?? 'BDT';
  const amountPoisha = INITIAL_FUNDING_AMOUNT_POISHA;

  // 1. Locate the active DEMO_FUNDING system account & equity ledger account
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

  const equityLedgerAccountId = systemAccount.ledgerAccountId;
  const reference = generatePublicReference('TXN');

  // 2. Insert financial_transactions record
  const transaction = await tx.financialTransaction.create({
    data: {
      reference,
      type: 'INITIAL_FUNDING',
      status: 'POSTED',
      amountPoisha,
      currency,
      payerWalletId: null,
      payeeWalletId: params.payeeWalletId,
      initiatedByUserId: null,
      beneficiaryUserId: params.beneficiaryUserId,
      note: params.note ?? 'Initial demo wallet funding',
    },
  });

  // 3. Prepare ledger entries (DEBIT equity, CREDIT liability)
  const entries: LedgerEntryInput[] = [
    {
      ledgerAccountId: equityLedgerAccountId,
      side: 'DEBIT',
      amountPoisha,
    },
    {
      ledgerAccountId: params.payeeLedgerAccountId,
      side: 'CREDIT',
      amountPoisha,
    },
  ];

  // Assert balanced double-entry preflight
  assertBalancedEntries(entries);

  // 4. Insert ledger_entries rows
  await tx.ledgerEntry.createMany({
    data: [
      {
        financialTransactionId: transaction.id,
        ledgerAccountId: equityLedgerAccountId,
        side: 'DEBIT',
        amountPoisha,
        currency,
      },
      {
        financialTransactionId: transaction.id,
        ledgerAccountId: params.payeeLedgerAccountId,
        side: 'CREDIT',
        amountPoisha,
        currency,
      },
    ],
  });

  // 5. Update wallet materialized projection balance
  await tx.wallet.update({
    where: { id: params.payeeWalletId },
    data: {
      availableBalancePoisha: { increment: amountPoisha },
      version: { increment: 1n },
    },
  });

  return {
    transaction,
    reference,
    amountPoisha,
    currency,
  };
}
