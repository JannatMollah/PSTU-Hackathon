/**
 * Background Cleanup Sweepers (PRD §8.3, §12, §18, Part 4 §4.6).
 *
 * Implements automated expiration sweeps for idempotency keys, money requests,
 * and auth sessions.
 */
import { prisma, withTx } from '@repo/database';
import { emitOutboxEvent } from '../outbox/outbox-relay.service.js';

export interface CleanupSweepResult {
  sweptCount: number;
}

/**
 * Sweep expired idempotency records.
 */
export async function sweepExpiredIdempotencyKeys(): Promise<CleanupSweepResult> {
  const now = new Date();
  const result = await prisma.idempotencyKey.deleteMany({
    where: {
      expiresAt: { lt: now },
    },
  });

  return { sweptCount: result.count };
}

/**
 * Sweep pending money requests that have passed their 7-day expiration.
 * Updates status to EXPIRED and emits outbox events for notification delivery.
 */
export async function sweepExpiredMoneyRequests(): Promise<CleanupSweepResult> {
  const now = new Date();

  // Find all pending expired requests
  const expiredRequests = await prisma.moneyRequest.findMany({
    where: {
      status: 'PENDING',
      expiresAt: { lte: now },
    },
    take: 100,
  });

  if (expiredRequests.length === 0) {
    return { sweptCount: 0 };
  }

  let sweptCount = 0;

  for (const req of expiredRequests) {
    await withTx(async (tx) => {
      // Transition status to EXPIRED
      await tx.moneyRequest.update({
        where: { id: req.id },
        data: {
          status: 'EXPIRED',
          resolvedAt: now,
        },
      });

      // Emit outbox event
      await emitOutboxEvent(tx, {
        aggregateType: 'MONEY_REQUEST',
        aggregateId: req.id,
        eventType: 'MONEY_REQUEST_EXPIRED',
        payload: {
          requestId: req.id,
          reference: req.reference,
          requesterUserId: req.requesterUserId,
          payerUserId: req.payerUserId,
          amountPoisha: req.amountPoisha.toString(),
          currency: req.currency,
          expiredAt: now.toISOString(),
        },
      });
    });

    sweptCount++;
  }

  return { sweptCount };
}

/**
 * Sweep expired auth sessions.
 */
export async function sweepExpiredSessions(): Promise<CleanupSweepResult> {
  const now = new Date();

  const result = await prisma.authSession.updateMany({
    where: {
      expiresAt: { lt: now },
      revokedAt: null,
    },
    data: {
      revokedAt: now,
    },
  });

  return { sweptCount: result.count };
}
