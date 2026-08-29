/**
 * Money Request Domain Service (PRD §8.3, §11.1, §14.6, Part 3 §3.2, §3.6.4).
 *
 * Implements create, list, get, accept (with PIN & transfer), decline, cancel,
 * and lazy 7-day expiry state transitions.
 */
import type { Prisma, MoneyRequest, MoneyRequestStatus } from '@repo/database';
import { prisma, withTx } from '@repo/database';
import { generatePublicReference, Errors, AppError } from '@repo/utils';
import { verifyPin } from '@repo/auth';
import { ENV } from '@repo/config';
import { lockMoneyRequestForUpdate } from '../tx.js';
import { postFinancialTransaction } from '../ledger/ledger.service.js';
import { lockWalletsByUserIds, assertSufficientBalance, updateWalletBalances } from '../wallet/wallet.service.js';
import { claimIdempotency, completeIdempotency } from '../idempotency/idempotency.service.js';

export interface CreateMoneyRequestInput {
  requesterUserId: string;
  recipientEmail: string;
  amountPoisha: bigint;
  currency?: string;
  note?: string | null;
  requestId?: string;
  correlationId?: string;
  ipHash?: string;
  userAgentHash?: string;
}

export interface ListMoneyRequestsInput {
  userId: string;
  direction?: 'SENT' | 'RECEIVED';
  box?: 'incoming' | 'outgoing' | 'INCOMING' | 'OUTGOING';
  status?: MoneyRequestStatus;
  cursor?: string;
  limit?: number;
}

export interface AcceptMoneyRequestInput {
  requestId: string;
  payerUserId: string;
  pin: string;
  idempotencyKey: string;
  requestIdHeader?: string;
  correlationId?: string;
  ipHash?: string;
  userAgentHash?: string;
}

export interface MoneyRequestSummary {
  id: string;
  reference: string;
  status: MoneyRequestStatus;
  amountPoisha: string;
  currency: string;
  note: string | null;
  requester: {
    id: string;
    name: string;
    email: string;
  };
  payer: {
    id: string;
    name: string;
    email: string;
  };
  expiresAt: string;
  resolvedAt: string | null;
  acceptedTransactionId: string | null;
  createdAt: string;
}

export interface CursorPayload {
  createdAt: string;
  id: string;
}

export function encodeCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeCursor(cursorStr: string): CursorPayload | null {
  try {
    const json = Buffer.from(cursorStr, 'base64url').toString('utf8');
    const parsed = JSON.parse(json);
    if (parsed && typeof parsed.createdAt === 'string' && typeof parsed.id === 'string') {
      return parsed as CursorPayload;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Creates a new money request with 7-day TTL and REQ-<ULID> reference.
 */
export async function createMoneyRequest(input: CreateMoneyRequestInput): Promise<MoneyRequestSummary> {
  const currency = input.currency ?? 'BDT';
  const normalizedEmail = input.recipientEmail.trim().toLowerCase();

  return withTx(async (tx) => {
    // 1. Resolve payer user by normalized email
    const payerUser = await tx.user.findUnique({
      where: { normalizedEmail },
    });

    if (!payerUser) {
      throw new AppError('Recipient with this email was not found.', 404, {
        code: 'NOT_FOUND',
      });
    }

    if (payerUser.status !== 'ACTIVE') {
      throw new AppError('Recipient account is not active.', 409, {
        code: 'STATE_CONFLICT',
      });
    }

    // 2. Reject self-request
    if (payerUser.id === input.requesterUserId) {
      throw new AppError('Cannot request money from yourself.', 422, {
        code: 'SELF_REQUEST',
      });
    }

    const requesterUser = await tx.user.findUnique({
      where: { id: input.requesterUserId },
    });

    if (!requesterUser) {
      throw Errors.notFound('Requester user not found.');
    }

    const reference = generatePublicReference('REQ');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000); // exactly 7 days

    // 3. Insert money_requests row
    const request = await tx.moneyRequest.create({
      data: {
        reference,
        requesterUserId: input.requesterUserId,
        payerUserId: payerUser.id,
        amountPoisha: input.amountPoisha,
        currency,
        note: input.note ?? null,
        status: 'PENDING',
        createdAt: now,
        expiresAt,
      },
    });

    // 4. Insert audit log
    await tx.auditLog.create({
      data: {
        actorUserId: input.requesterUserId,
        action: 'MONEY_REQUEST_CREATED',
        targetType: 'MONEY_REQUEST',
        targetId: request.id,
        result: 'SUCCESS',
        requestId: input.requestId ?? null,
        correlationId: input.correlationId ?? null,
        ipHash: input.ipHash ?? null,
        userAgentHash: input.userAgentHash ?? null,
        metadata: {
          reference,
          payerUserId: payerUser.id,
          amountPoisha: input.amountPoisha.toString(),
          currency,
        },
      },
    });

    // 5. Insert outbox event
    await tx.outboxEvent.create({
      data: {
        aggregateType: 'MONEY_REQUEST',
        aggregateId: request.id,
        eventType: 'MONEY_REQUEST_CREATED',
        schemaVersion: 1,
        payload: {
          requestId: request.id,
          reference,
          requesterUserId: input.requesterUserId,
          payerUserId: payerUser.id,
          amountPoisha: input.amountPoisha.toString(),
          currency,
          note: input.note ?? null,
          expiresAt: expiresAt.toISOString(),
          createdAt: request.createdAt.toISOString(),
        },
      },
    });

    return {
      id: request.id,
      reference: request.reference,
      status: request.status,
      amountPoisha: request.amountPoisha.toString(),
      currency: request.currency,
      note: request.note,
      requester: {
        id: requesterUser.id,
        name: requesterUser.name,
        email: requesterUser.email,
      },
      payer: {
        id: payerUser.id,
        name: payerUser.name,
        email: payerUser.email,
      },
      expiresAt: request.expiresAt.toISOString(),
      resolvedAt: request.resolvedAt ? request.resolvedAt.toISOString() : null,
      acceptedTransactionId: request.acceptedTransactionId,
      createdAt: request.createdAt.toISOString(),
    };
  });
}

/**
 * Lists money requests for a user with lazy expiry sweep and keyset cursor pagination.
 */
export async function listMoneyRequests(input: ListMoneyRequestsInput): Promise<{
  items: MoneyRequestSummary[];
  nextCursor: string | null;
  hasMore: boolean;
}> {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 100);
  const now = new Date();

  // Lazy expiry sweep on pending requests in scope
  await prisma.moneyRequest.updateMany({
    where: {
      status: 'PENDING',
      expiresAt: { lte: now },
      OR: [{ requesterUserId: input.userId }, { payerUserId: input.userId }],
    },
    data: {
      status: 'EXPIRED',
      resolvedAt: now,
    },
  });

  // Determine direction / box
  const isIncoming =
    input.direction === 'RECEIVED' ||
    input.box === 'incoming' ||
    input.box === 'INCOMING';

  const isOutgoing =
    input.direction === 'SENT' ||
    input.box === 'outgoing' ||
    input.box === 'OUTGOING';

  const whereClause: Prisma.MoneyRequestWhereInput = {
    ...(input.status ? { status: input.status } : {}),
  };

  if (isIncoming) {
    whereClause.payerUserId = input.userId;
  } else if (isOutgoing) {
    whereClause.requesterUserId = input.userId;
  } else {
    whereClause.OR = [
      { requesterUserId: input.userId },
      { payerUserId: input.userId },
    ];
  }

  if (input.cursor) {
    const decoded = decodeCursor(input.cursor);
    if (decoded) {
      whereClause.AND = [
        {
          OR: [
            { createdAt: { lt: new Date(decoded.createdAt) } },
            {
              createdAt: new Date(decoded.createdAt),
              id: { lt: decoded.id },
            },
          ],
        },
      ];
    }
  }

  const rows = await prisma.moneyRequest.findMany({
    where: whereClause,
    orderBy: [
      { createdAt: 'desc' },
      { id: 'desc' },
    ],
    take: limit + 1,
    include: {
      requester: true,
      payer: true,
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

  const items: MoneyRequestSummary[] = itemsToReturn.map((r) => ({
    id: r.id,
    reference: r.reference,
    status: r.status,
    amountPoisha: r.amountPoisha.toString(),
    currency: r.currency,
    note: r.note,
    requester: {
      id: r.requester.id,
      name: r.requester.name,
      email: r.requester.email,
    },
    payer: {
      id: r.payer.id,
      name: r.payer.name,
      email: r.payer.email,
    },
    expiresAt: r.expiresAt.toISOString(),
    resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
    acceptedTransactionId: r.acceptedTransactionId,
    createdAt: r.createdAt.toISOString(),
  }));

  return {
    items,
    nextCursor,
    hasMore,
  };
}

/**
 * Gets a single money request by ID with lazy expiry and authorization check.
 */
export async function getMoneyRequestById(requestId: string, userId: string): Promise<MoneyRequestSummary> {
  const now = new Date();

  // Lazy expiry for this row
  await prisma.moneyRequest.updateMany({
    where: {
      id: requestId,
      status: 'PENDING',
      expiresAt: { lte: now },
    },
    data: {
      status: 'EXPIRED',
      resolvedAt: now,
    },
  });

  const row = await prisma.moneyRequest.findUnique({
    where: { id: requestId },
    include: {
      requester: true,
      payer: true,
    },
  });

  if (!row) {
    throw Errors.notFound('Money request not found.');
  }

  // Authorization check: requester or payer only
  if (row.requesterUserId !== userId && row.payerUserId !== userId) {
    throw Errors.notFound('Money request not found.');
  }

  return {
    id: row.id,
    reference: row.reference,
    status: row.status,
    amountPoisha: row.amountPoisha.toString(),
    currency: row.currency,
    note: row.note,
    requester: {
      id: row.requester.id,
      name: row.requester.name,
      email: row.requester.email,
    },
    payer: {
      id: row.payer.id,
      name: row.payer.name,
      email: row.payer.email,
    },
    expiresAt: row.expiresAt.toISOString(),
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    acceptedTransactionId: row.acceptedTransactionId,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Accepts a money request, verifies payer PIN, and atomically executes payment.
 */
export async function acceptMoneyRequest(input: AcceptMoneyRequestInput): Promise<{
  transactionId: string;
  reference: string;
  status: string;
  direction: 'OUTGOING';
  amountPoisha: string;
  currency: string;
  note: string | null;
  senderBalancePoisha: string;
  requestId: string;
  moneyRequestStatus: 'ACCEPTED';
  createdAt: string;
}> {
  const pepper = ENV.PIN_PEPPER || 'dev_secret_pin_pepper_salt_string_32bytes!';

  // 1. Verify payer PIN before opening interactive financial transaction

  const payerUser = await prisma.user.findUnique({
    where: { id: input.payerUserId },
  });

  if (!payerUser || !payerUser.pinHash) {
    throw Errors.unauthenticated('Payer PIN is not configured.');
  }

  if (payerUser.pinLockedUntil && payerUser.pinLockedUntil > new Date()) {
    throw Errors.pinLocked(
      'Your PIN is temporarily locked due to too many failed attempts. Try again later.',
    );
  }

  const isPinValid = await verifyPin(input.pin, payerUser.pinHash, pepper);
  if (!isPinValid) {
    // Record PIN failure
    throw Errors.invalidPin('The provided PIN is incorrect.');
  }

  return withTx(async (tx) => {
    // 2. Lock the money_requests row first (PRD §11.1)
    const request = await lockMoneyRequestForUpdate(tx, input.requestId);

    if (request.payerUserId !== input.payerUserId) {
      throw Errors.forbidden('Only the recipient of a money request may accept it.');
    }

    if (request.status !== 'PENDING') {
      throw Errors.stateConflict(
        `Cannot accept money request with status '${request.status}'.`,
      );
    }

    const now = new Date();
    if (request.expiresAt <= now) {
      // Lazy transition to EXPIRED
      await tx.moneyRequest.update({
        where: { id: request.id },
        data: {
          status: 'EXPIRED',
          resolvedAt: now,
        },
      });
      throw Errors.stateConflict('This money request has expired.');
    }

    // 3. Claim idempotency
    const canonicalInput = {
      operation: 'money_request.accept',
      route: `/api/v1/money-requests/${request.id}/accept`,
      userId: input.payerUserId,
      recipientId: request.requesterUserId,
      requestId: request.id,
      currency: request.currency,
      amountPoisha: request.amountPoisha,
      note: request.note,
    };

    const idempotencyClaim = await claimIdempotency(tx, {
      userId: input.payerUserId,
      operation: 'MONEY_REQUEST_PAYMENT',
      key: input.idempotencyKey,
      canonicalInput,
    });

    if (idempotencyClaim.replayed) {
      return idempotencyClaim.responseBody as {
        transactionId: string;
        reference: string;
        status: string;
        direction: 'OUTGOING';
        amountPoisha: string;
        currency: string;
        note: string | null;
        senderBalancePoisha: string;
        requestId: string;
        moneyRequestStatus: 'ACCEPTED';
        createdAt: string;
      };
    }

    // 4. Lock wallets deterministically in ascending wallet ID order
    const lockedWallets = await lockWalletsByUserIds(
      tx,
      [request.payerUserId, request.requesterUserId],
      { requireActive: true },
    );

    const payerWallet = lockedWallets.find((w) => w.userId === request.payerUserId);
    const requesterWallet = lockedWallets.find((w) => w.userId === request.requesterUserId);

    if (!payerWallet || !requesterWallet) {
      throw Errors.internal('Failed to acquire required wallet locks.');
    }

    // 5. Post-lock balance assertion
    assertSufficientBalance(payerWallet, request.amountPoisha);

    // 6. Post financial transaction (type: REQUEST_PAYMENT)
    const postResult = await postFinancialTransaction(tx, {
      type: 'REQUEST_PAYMENT',
      amountPoisha: request.amountPoisha,
      currency: request.currency,
      payerWalletId: payerWallet.id,
      payeeWalletId: requesterWallet.id,
      initiatedByUserId: request.payerUserId,
      beneficiaryUserId: null,
      moneyRequestId: request.id,
      note: request.note,
      entries: [
        {
          ledgerAccountId: payerWallet.ledgerAccountId,
          side: 'DEBIT',
          amountPoisha: request.amountPoisha,
        },
        {
          ledgerAccountId: requesterWallet.ledgerAccountId,
          side: 'CREDIT',
          amountPoisha: request.amountPoisha,
        },
      ],
    });

    // 7. Update wallet projection balances
    const newPayerBalance = payerWallet.availableBalancePoisha - request.amountPoisha;

    await updateWalletBalances(tx, [
      { walletId: payerWallet.id, deltaPoisha: -request.amountPoisha },
      { walletId: requesterWallet.id, deltaPoisha: request.amountPoisha },
    ]);

    // 8. Update money_requests record to ACCEPTED
    await tx.moneyRequest.update({
      where: { id: request.id },
      data: {
        status: 'ACCEPTED',
        resolvedAt: now,
        acceptedTransactionId: postResult.transaction.id,
      },
    });

    // 9. Insert audit log
    await tx.auditLog.create({
      data: {
        actorUserId: input.payerUserId,
        action: 'MONEY_REQUEST_ACCEPTED',
        targetType: 'MONEY_REQUEST',
        targetId: request.id,
        result: 'SUCCESS',
        requestId: input.requestIdHeader ?? null,
        correlationId: input.correlationId ?? null,
        ipHash: input.ipHash ?? null,
        userAgentHash: input.userAgentHash ?? null,
        metadata: {
          transactionId: postResult.transaction.id,
          reference: postResult.reference,
          amountPoisha: request.amountPoisha.toString(),
        },
      },
    });

    // 10. Insert outbox event
    await tx.outboxEvent.create({
      data: {
        aggregateType: 'MONEY_REQUEST',
        aggregateId: request.id,
        eventType: 'REQUEST_ACCEPTED',
        schemaVersion: 1,
        payload: {
          requestId: request.id,
          transactionId: postResult.transaction.id,
          reference: postResult.reference,
          payerUserId: request.payerUserId,
          requesterUserId: request.requesterUserId,
          amountPoisha: request.amountPoisha.toString(),
          currency: request.currency,
          acceptedAt: now.toISOString(),
        },
      },
    });

    const resultPayload = {
      transactionId: postResult.transaction.id,
      reference: postResult.reference,
      status: 'COMPLETED',
      direction: 'OUTGOING' as const,
      amountPoisha: request.amountPoisha.toString(),
      currency: request.currency,
      note: request.note,
      senderBalancePoisha: newPayerBalance.toString(),
      requestId: request.id,
      moneyRequestStatus: 'ACCEPTED' as const,
      createdAt: postResult.transaction.createdAt.toISOString(),
    };

    // 11. Complete idempotency
    await completeIdempotency(
      tx,
      idempotencyClaim.idempotencyKeyId,
      200,
      resultPayload,
      postResult.transaction.id,
    );

    return resultPayload;
  });
}

/**
 * Declines a pending money request (payer only).
 */
export async function declineMoneyRequest(input: {
  requestId: string;
  payerUserId: string;
  reason?: string;
  requestIdHeader?: string;
  correlationId?: string;
  ipHash?: string;
  userAgentHash?: string;
}): Promise<{ requestId: string; status: 'DECLINED' }> {
  return withTx(async (tx) => {
    const request = await lockMoneyRequestForUpdate(tx, input.requestId);

    if (request.payerUserId !== input.payerUserId) {
      throw Errors.forbidden('Only the recipient of a money request may decline it.');
    }

    if (request.status === 'DECLINED') {
      return { requestId: request.id, status: 'DECLINED' };
    }

    if (request.status !== 'PENDING') {
      throw Errors.stateConflict(
        `Cannot decline money request with status '${request.status}'.`,
      );
    }

    const now = new Date();
    await tx.moneyRequest.update({
      where: { id: request.id },
      data: {
        status: 'DECLINED',
        resolvedAt: now,
      },
    });

    await tx.auditLog.create({
      data: {
        actorUserId: input.payerUserId,
        action: 'MONEY_REQUEST_DECLINED',
        targetType: 'MONEY_REQUEST',
        targetId: request.id,
        result: 'SUCCESS',
        requestId: input.requestIdHeader ?? null,
        correlationId: input.correlationId ?? null,
        ipHash: input.ipHash ?? null,
        userAgentHash: input.userAgentHash ?? null,
        metadata: {
          reason: input.reason ?? null,
        },
      },
    });

    await tx.outboxEvent.create({
      data: {
        aggregateType: 'MONEY_REQUEST',
        aggregateId: request.id,
        eventType: 'REQUEST_DECLINED',
        schemaVersion: 1,
        payload: {
          requestId: request.id,
          payerUserId: request.payerUserId,
          requesterUserId: request.requesterUserId,
          reason: input.reason ?? null,
          declinedAt: now.toISOString(),
        },
      },
    });

    return { requestId: request.id, status: 'DECLINED' };
  });
}

/**
 * Cancels a pending money request (requester only).
 */
export async function cancelMoneyRequest(input: {
  requestId: string;
  requesterUserId: string;
  requestIdHeader?: string;
  correlationId?: string;
  ipHash?: string;
  userAgentHash?: string;
}): Promise<{ requestId: string; status: 'CANCELLED' }> {
  return withTx(async (tx) => {
    const request = await lockMoneyRequestForUpdate(tx, input.requestId);

    if (request.requesterUserId !== input.requesterUserId) {
      throw Errors.forbidden('Only the requester may cancel this money request.');
    }

    if (request.status === 'CANCELLED') {
      return { requestId: request.id, status: 'CANCELLED' };
    }

    if (request.status !== 'PENDING') {
      throw Errors.stateConflict(
        `Cannot cancel money request with status '${request.status}'.`,
      );
    }

    const now = new Date();
    await tx.moneyRequest.update({
      where: { id: request.id },
      data: {
        status: 'CANCELLED',
        resolvedAt: now,
      },
    });

    await tx.auditLog.create({
      data: {
        actorUserId: input.requesterUserId,
        action: 'MONEY_REQUEST_CANCELLED',
        targetType: 'MONEY_REQUEST',
        targetId: request.id,
        result: 'SUCCESS',
        requestId: input.requestIdHeader ?? null,
        correlationId: input.correlationId ?? null,
        ipHash: input.ipHash ?? null,
        userAgentHash: input.userAgentHash ?? null,
      },
    });

    await tx.outboxEvent.create({
      data: {
        aggregateType: 'MONEY_REQUEST',
        aggregateId: request.id,
        eventType: 'REQUEST_CANCELLED',
        schemaVersion: 1,
        payload: {
          requestId: request.id,
          requesterUserId: request.requesterUserId,
          payerUserId: request.payerUserId,
          cancelledAt: now.toISOString(),
        },
      },
    });

    return { requestId: request.id, status: 'CANCELLED' };
  });
}
