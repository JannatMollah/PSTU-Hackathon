/**
 * Transaction History Domain Service (PRD §14.5, Part 3 §3.2, §3.6.5).
 *
 * Implements keyset cursor-paginated transaction history with filters, search,
 * and authorized transaction detail reads.
 */
import type { Prisma, FinancialTransactionType } from '@repo/database';
import { prisma } from '@repo/database';
import { Errors } from '@repo/utils';
import { encodeCursor, decodeCursor } from '../money-request/money-request.service.js';

export interface ListTransactionsInput {
  userId: string;
  cursor?: string;
  limit?: number;
  direction?: 'INCOMING' | 'OUTGOING' | 'SENT' | 'RECEIVED';
  type?: string;
  from?: string;
  to?: string;
  search?: string;
  minAmountPoisha?: string;
  maxAmountPoisha?: string;
  sort?: 'newest' | 'oldest' | 'NEWEST' | 'OLDEST';
}

export interface TransactionSummaryItem {
  transactionId: string;
  reference: string;
  type: FinancialTransactionType;
  direction: 'INCOMING' | 'OUTGOING';
  amountPoisha: string;
  currency: string;
  counterpartyName: string | null;
  counterpartyEmail: string | null;
  note: string | null;
  createdAt: string;
}

export interface TransactionDetail {
  transactionId: string;
  reference: string;
  type: FinancialTransactionType;
  status: string;
  amountPoisha: string;
  currency: string;
  note: string | null;
  sender: {
    userId: string;
    name: string;
    email: string;
  } | null;
  recipient: {
    userId: string;
    name: string;
    email: string;
  } | null;
  entries: Array<{
    accountCode: string;
    side: 'DEBIT' | 'CREDIT';
    amountPoisha: string;
  }>;
  createdAt: string;
}

/**
 * Lists transactions for a user with keyset cursor pagination, filters, and counterparty metadata.
 */
export async function listTransactions(input: ListTransactionsInput): Promise<{
  items: TransactionSummaryItem[];
  nextCursor: string | null;
  hasMore: boolean;
}> {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 100);
  const isOldest = input.sort === 'oldest' || input.sort === 'OLDEST';

  // Map API type names if needed
  let mappedType: FinancialTransactionType | undefined;
  if (input.type) {
    if (input.type === 'TRANSFER' || input.type === 'P2P_TRANSFER') {
      mappedType = 'P2P_TRANSFER';
    } else if (input.type === 'MONEY_REQUEST_PAYMENT' || input.type === 'REQUEST_PAYMENT') {
      mappedType = 'REQUEST_PAYMENT';
    } else if (input.type === 'INITIAL_FUNDING' || input.type === 'REVERSAL') {
      mappedType = input.type as FinancialTransactionType;
    }
  }

  const isIncoming = input.direction === 'INCOMING' || input.direction === 'RECEIVED';
  const isOutgoing = input.direction === 'OUTGOING' || input.direction === 'SENT';

  // Build Prisma where conditions
  const whereConditions: Prisma.FinancialTransactionWhereInput[] = [];

  if (isIncoming) {
    whereConditions.push({
      OR: [
        { payeeWallet: { userId: input.userId } },
        { beneficiaryUserId: input.userId },
      ],
    });
  } else if (isOutgoing) {
    whereConditions.push({
      OR: [
        { payerWallet: { userId: input.userId } },
        { initiatedByUserId: input.userId },
      ],
    });
  } else {
    whereConditions.push({
      OR: [
        { payerWallet: { userId: input.userId } },
        { payeeWallet: { userId: input.userId } },
        { initiatedByUserId: input.userId },
        { beneficiaryUserId: input.userId },
      ],
    });
  }

  if (mappedType) {
    whereConditions.push({ type: mappedType });
  }

  if (input.from) {
    whereConditions.push({ createdAt: { gte: new Date(input.from) } });
  }

  if (input.to) {
    whereConditions.push({ createdAt: { lte: new Date(input.to) } });
  }

  if (input.minAmountPoisha) {
    whereConditions.push({ amountPoisha: { gte: BigInt(input.minAmountPoisha) } });
  }

  if (input.maxAmountPoisha) {
    whereConditions.push({ amountPoisha: { lte: BigInt(input.maxAmountPoisha) } });
  }

  if (input.search && input.search.trim().length > 0) {
    const q = input.search.trim();
    whereConditions.push({
      OR: [
        { reference: { contains: q, mode: 'insensitive' } },
        { note: { contains: q, mode: 'insensitive' } },
        { initiatedBy: { email: { contains: q, mode: 'insensitive' } } },
        { initiatedBy: { name: { contains: q, mode: 'insensitive' } } },
        { beneficiary: { email: { contains: q, mode: 'insensitive' } } },
        { beneficiary: { name: { contains: q, mode: 'insensitive' } } },
        { payerWallet: { user: { email: { contains: q, mode: 'insensitive' } } } },
        { payerWallet: { user: { name: { contains: q, mode: 'insensitive' } } } },
        { payeeWallet: { user: { email: { contains: q, mode: 'insensitive' } } } },
        { payeeWallet: { user: { name: { contains: q, mode: 'insensitive' } } } },
      ],
    });
  }

  if (input.cursor) {
    const decoded = decodeCursor(input.cursor);
    if (decoded) {
      if (isOldest) {
        whereConditions.push({
          OR: [
            { createdAt: { gt: new Date(decoded.createdAt) } },
            {
              createdAt: new Date(decoded.createdAt),
              id: { gt: decoded.id },
            },
          ],
        });
      } else {
        whereConditions.push({
          OR: [
            { createdAt: { lt: new Date(decoded.createdAt) } },
            {
              createdAt: new Date(decoded.createdAt),
              id: { lt: decoded.id },
            },
          ],
        });
      }
    }
  }

  const finalWhere: Prisma.FinancialTransactionWhereInput = {
    AND: whereConditions,
  };

  const rows = await prisma.financialTransaction.findMany({
    where: finalWhere,
    orderBy: [
      { createdAt: isOldest ? 'asc' : 'desc' },
      { id: isOldest ? 'asc' : 'desc' },
    ],
    take: limit + 1,
    include: {
      payerWallet: { include: { user: true } },
      payeeWallet: { include: { user: true } },
      initiatedBy: true,
      beneficiary: true,
    },
  });

  const hasMore = rows.length > limit;
  const itemsToReturn = hasMore ? rows.slice(0, limit) : rows;

  let nextCursor: string | null = null;
  if (hasMore && itemsToReturn.length > 0) {
    const lastItem = itemsToReturn[itemsToReturn.length - 1]!;
    nextCursor = encodeCursor({
      createdAt: lastItem.createdAt.toISOString(),
      id: lastItem.id,
    });
  }

  const items: TransactionSummaryItem[] = itemsToReturn.map((tx) => {
    const isPayer =
      tx.payerWallet?.userId === input.userId || tx.initiatedByUserId === input.userId;

    const direction: 'INCOMING' | 'OUTGOING' = isPayer ? 'OUTGOING' : 'INCOMING';

    let counterpartyName: string | null = null;
    let counterpartyEmail: string | null = null;

    if (direction === 'OUTGOING') {
      const recipientUser = tx.payeeWallet?.user ?? tx.beneficiary;
      counterpartyName = recipientUser?.name ?? null;
      counterpartyEmail = recipientUser?.email ?? null;
    } else {
      const senderUser = tx.payerWallet?.user ?? tx.initiatedBy;
      counterpartyName = senderUser?.name ?? (tx.type === 'INITIAL_FUNDING' ? 'Platform Demo Funding' : null);
      counterpartyEmail = senderUser?.email ?? null;
    }

    return {
      transactionId: tx.id,
      reference: tx.reference,
      type: tx.type,
      direction,
      amountPoisha: tx.amountPoisha.toString(),
      currency: tx.currency,
      counterpartyName,
      counterpartyEmail,
      note: tx.note,
      createdAt: tx.createdAt.toISOString(),
    };
  });

  return {
    items,
    nextCursor,
    hasMore,
  };
}

/**
 * Gets a single transaction by ID with ledger entries (authorized for parties only).
 */
export async function getTransactionById(transactionId: string, userId: string): Promise<TransactionDetail> {
  const tx = await prisma.financialTransaction.findUnique({
    where: { id: transactionId },
    include: {
      payerWallet: { include: { user: true } },
      payeeWallet: { include: { user: true } },
      initiatedBy: true,
      beneficiary: true,
      ledgerEntries: {
        include: {
          ledgerAccount: true,
        },
      },
    },
  });

  if (!tx) {
    throw Errors.notFound('Transaction not found.');
  }

  // Authorization check: requester must be sender/payer or recipient/payee
  const isPayer = tx.payerWallet?.userId === userId || tx.initiatedByUserId === userId;
  const isPayee = tx.payeeWallet?.userId === userId || tx.beneficiaryUserId === userId;

  if (!isPayer && !isPayee) {
    throw Errors.notFound('Transaction not found.');
  }

  const senderUser = tx.payerWallet?.user ?? tx.initiatedBy;
  const recipientUser = tx.payeeWallet?.user ?? tx.beneficiary;

  return {
    transactionId: tx.id,
    reference: tx.reference,
    type: tx.type,
    status: tx.status,
    amountPoisha: tx.amountPoisha.toString(),
    currency: tx.currency,
    note: tx.note,
    sender: senderUser
      ? {
          userId: senderUser.id,
          name: senderUser.name,
          email: senderUser.email,
        }
      : null,
    recipient: recipientUser
      ? {
          userId: recipientUser.id,
          name: recipientUser.name,
          email: recipientUser.email,
        }
      : null,
    entries: tx.ledgerEntries.map((e) => ({
      accountCode: e.ledgerAccount.code,
      side: e.side,
      amountPoisha: e.amountPoisha.toString(),
    })),
    createdAt: tx.createdAt.toISOString(),
  };
}
