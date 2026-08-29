/**
 * Ledger Domain Service (PRD §10, Part 3 §3.2, §3.6.1).
 *
 * Implements double-entry ledger posting, preflight balance validation,
 * append-only entry creation, and unique financial transaction reference generation.
 */
import type { Prisma, FinancialTransaction, FinancialTransactionType, LedgerEntry } from '@repo/database';
import { generatePublicReference, Errors } from '@repo/utils';
import { assertBalancedEntries, assertPositiveAmount, type LedgerEntryInput } from '../tx.js';

export interface CreateFinancialTransactionInput {
  type: FinancialTransactionType;
  amountPoisha: bigint;
  currency?: string;
  payerWalletId?: string | null;
  payeeWalletId?: string | null;
  initiatedByUserId?: string | null;
  beneficiaryUserId?: string | null;
  moneyRequestId?: string | null;
  reversesTransactionId?: string | null;
  note?: string | null;
  entries: readonly LedgerEntryInput[];
}

export interface PostFinancialTransactionResult {
  transaction: FinancialTransaction;
  reference: string;
  entries: LedgerEntry[];
}

/**
 * Creates a financial transaction and posts its balanced double-entry ledger lines.
 *
 * Must be executed within an active database transaction (`withTx`).
 */
export async function postFinancialTransaction(
  tx: Prisma.TransactionClient,
  input: CreateFinancialTransactionInput,
): Promise<PostFinancialTransactionResult> {
  const currency = input.currency ?? 'BDT';
  assertPositiveAmount(input.amountPoisha);

  // 1. Assert balanced double-entry lines preflight
  if (input.entries.length < 2) {
    throw Errors.validation('Financial transaction requires at least 2 balanced ledger entries.');
  }
  assertBalancedEntries(input.entries);

  // Verify that total debit matches the transaction amount
  let debitTotal = 0n;
  for (const entry of input.entries) {
    if (entry.side === 'DEBIT') {
      debitTotal += entry.amountPoisha;
    }
  }
  if (debitTotal !== input.amountPoisha) {
    throw Errors.internal(
      `Ledger entry debit total (${debitTotal}) does not match transaction amount (${input.amountPoisha}).`,
    );
  }

  // 2. Generate unique TXN reference
  const reference = generatePublicReference('TXN');

  // 3. Insert financial_transactions record
  const transaction = await tx.financialTransaction.create({
    data: {
      reference,
      type: input.type,
      status: 'POSTED',
      amountPoisha: input.amountPoisha,
      currency,
      payerWalletId: input.payerWalletId ?? null,
      payeeWalletId: input.payeeWalletId ?? null,
      initiatedByUserId: input.initiatedByUserId ?? null,
      beneficiaryUserId: input.beneficiaryUserId ?? null,
      moneyRequestId: input.moneyRequestId ?? null,
      reversesTransactionId: input.reversesTransactionId ?? null,
      note: input.note ?? null,
    },
  });

  // 4. Insert ledger_entries rows (append-only)
  await tx.ledgerEntry.createMany({
    data: input.entries.map((e) => ({
      financialTransactionId: transaction.id,
      ledgerAccountId: e.ledgerAccountId,
      side: e.side,
      amountPoisha: e.amountPoisha,
      currency,
    })),
  });

  const entries = await tx.ledgerEntry.findMany({
    where: { financialTransactionId: transaction.id },
  });

  return {
    transaction,
    reference,
    entries,
  };
}
