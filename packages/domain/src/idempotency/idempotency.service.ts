/**
 * Idempotency Domain Service (PRD §12, Part 3 §3.2, §3.6.3).
 *
 * Implements claim, complete, replay, conflict detection, and retry lifecycle
 * for state-changing financial mutations.
 */
import { Prisma } from '@prisma/client';
import type { IdempotencyKey, IdempotencyStatus } from '@repo/database';
import { fingerprintOperation, type CanonicalOperationInput, Errors, AppError } from '@repo/utils';

export interface ClaimIdempotencyInput {
  userId: string;
  operation: string;
  key: string;
  canonicalInput: CanonicalOperationInput;
  lockOwner?: string;
  ttlSeconds?: number;
}

export type ClaimIdempotencyResult =
  | {
      replayed: false;
      idempotencyKeyId: string;
    }
  | {
      replayed: true;
      status: 'COMPLETED';
      responseStatus: number;
      responseBody: unknown;
      financialTransactionId: string | null;
    };

/**
 * Claims an idempotency key inside the transaction.
 *
 * - If not seen before: creates a `PROCESSING` record and returns `{ replayed: false }`.
 * - If seen and `COMPLETED`: returns `{ replayed: true, responseStatus, responseBody }`.
 * - If seen and `PROCESSING`: throws `409 IDEMPOTENCY_IN_PROGRESS`.
 * - If seen and fingerprints mismatch: throws `409 IDEMPOTENCY_CONFLICT`.
 * - If seen and `FAILED_FINAL`: re-throws the original error.
 * - If seen and `FAILED_RETRYABLE`: reclaims to `PROCESSING` and returns `{ replayed: false }`.
 */
export async function claimIdempotency(
  tx: Prisma.TransactionClient,
  input: ClaimIdempotencyInput,
): Promise<ClaimIdempotencyResult> {
  const requestHash = fingerprintOperation(input.canonicalInput);
  const ttlSeconds = input.ttlSeconds ?? 24 * 60 * 60; // 24 hours minimum
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

  // Look up existing idempotency record
  const existing = await tx.idempotencyKey.findUnique({
    where: {
      userId_operation_key: {
        userId: input.userId,
        operation: input.operation,
        key: input.key,
      },
    },
  });

  if (!existing) {
    // Insert new PROCESSING row
    const created = await tx.idempotencyKey.create({
      data: {
        userId: input.userId,
        operation: input.operation,
        key: input.key,
        requestHash,
        status: 'PROCESSING',
        lockOwner: input.lockOwner ?? null,
        lockedAt: input.lockOwner ? new Date() : null,
        expiresAt,
      },
    });

    return {
      replayed: false,
      idempotencyKeyId: created.id,
    };
  }

  // Compare request fingerprint
  if (existing.requestHash !== requestHash) {
    throw Errors.idempotencyConflict(
      'Idempotency key was previously used with different request parameters.',
    );
  }

  // Handle existing states
  switch (existing.status) {
    case 'COMPLETED': {
      return {
        replayed: true,
        status: 'COMPLETED',
        responseStatus: existing.responseStatus ?? 200,
        responseBody: existing.responseBody,
        financialTransactionId: existing.financialTransactionId,
      };
    }

    case 'PROCESSING': {
      throw Errors.idempotencyInProgress(
        'An operation with this idempotency key is currently in progress. Please retry shortly.',
      );
    }

    case 'FAILED_FINAL': {
      const errBody = existing.responseBody as { code?: string; message?: string } | null;
      throw new AppError(
        errBody?.message ?? 'The original operation failed permanently.',
        existing.responseStatus ?? 400,
        { code: errBody?.code ?? 'VALIDATION_ERROR' },
      );
    }

    case 'FAILED_RETRYABLE': {
      // Reclaim to PROCESSING
      await tx.idempotencyKey.update({
        where: { id: existing.id },
        data: {
          status: 'PROCESSING',
          lockOwner: input.lockOwner ?? null,
          lockedAt: input.lockOwner ? new Date() : null,
          responseStatus: null,
          responseBody: Prisma.DbNull,
          expiresAt,
        },
      });

      return {
        replayed: false,
        idempotencyKeyId: existing.id,
      };
    }

    default:
      throw Errors.internal(`Unknown idempotency status: ${existing.status}`);
  }
}

/**
 * Marks an idempotency record as COMPLETED with its response payload.
 */
export async function completeIdempotency(
  tx: Prisma.TransactionClient,
  idempotencyKeyId: string,
  responseStatus: number,
  responseBody: unknown,
  financialTransactionId?: string | null,
): Promise<IdempotencyKey> {
  return tx.idempotencyKey.update({
    where: { id: idempotencyKeyId },
    data: {
      status: 'COMPLETED',
      responseStatus,
      responseBody: responseBody as Prisma.InputJsonValue,
      financialTransactionId: financialTransactionId ?? null,
      lockOwner: null,
      lockedAt: null,
    },
  });
}

/**
 * Marks an idempotency record as FAILED (retryable or final).
 */
export async function failIdempotency(
  tx: Prisma.TransactionClient,
  idempotencyKeyId: string,
  responseStatus: number,
  errorBody: unknown,
  isRetryable = false,
): Promise<IdempotencyKey> {
  const status: IdempotencyStatus = isRetryable ? 'FAILED_RETRYABLE' : 'FAILED_FINAL';
  return tx.idempotencyKey.update({
    where: { id: idempotencyKeyId },
    data: {
      status,
      responseStatus,
      responseBody: errorBody as Prisma.InputJsonValue,
      lockOwner: null,
      lockedAt: null,
    },
  });
}
