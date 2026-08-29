/**
 * PIN Change Domain Service (PRD §6.2, §16.4, Part 4 §4.6.4).
 *
 * Implements authenticated PIN change, lockout tracking, policy validation,
 * hash upgrade, selective session revocation (preserves current session),
 * audit logging, and outbox event publication.
 */
import { prisma, withTx } from '@repo/database';
import { verifyPin, hashPin, validatePinPolicy } from '@repo/auth';
import { ENV } from '@repo/config';
import { Errors, AppError } from '@repo/utils';
import { emitOutboxEvent } from '../outbox/outbox-relay.service.js';

export interface ChangePinInput {
  userId: string;
  currentSessionId?: string;
  currentPin: string;
  newPin: string;
  requestId?: string;
  ipHash?: string;
  userAgentHash?: string;
}

export async function changePin(input: ChangePinInput): Promise<{ changedAt: string }> {
  const pepper = ENV.PIN_PEPPER || 'dev_secret_pin_pepper_salt_string_32bytes!';
  const now = new Date();

  // 1. Fetch user and check lockout
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
  });

  if (!user || user.status !== 'ACTIVE' || !user.pinHash) {
    throw Errors.unauthenticated('Account not eligible for PIN change.');
  }

  if (user.pinLockedUntil && user.pinLockedUntil > now) {
    throw Errors.pinLocked('PIN is temporarily locked due to too many failed attempts.');
  }

  // 2. Verify current PIN
  const isCurrentPinValid = await verifyPin(input.currentPin, user.pinHash, pepper);
  if (!isCurrentPinValid) {
    // Record failed attempt in audit log
    await prisma.auditLog.create({
      data: {
        actorUserId: user.id,
        action: 'PIN_CHANGE_FAILED',
        targetType: 'USER',
        targetId: user.id,
        result: 'FAILURE',
        requestId: input.requestId ?? null,
        ipHash: input.ipHash ?? null,
        userAgentHash: input.userAgentHash ?? null,
        metadata: { reason: 'INVALID_CURRENT_PIN' },
      },
    });

    throw Errors.invalidPin('Current PIN is incorrect.');
  }

  // 3. Disallow reusing the current PIN
  if (input.newPin === input.currentPin) {
    throw new AppError('New PIN must be different from current PIN.', 422, {
      code: 'PIN_REUSE',
    });
  }

  // 4. Validate new PIN policy
  const policyResult = validatePinPolicy(input.newPin);
  if (!policyResult.valid) {
    throw Errors.validation(policyResult.error ?? 'New PIN does not meet security requirements.');
  }

  // 5. Hash new PIN with Argon2id + Pepper
  const newPinHash = await hashPin(input.newPin, pepper);
  const nextPinVersion = user.pinVersion + 1;

  // 6. Execute atomic update
  await withTx(async (tx) => {
    // Update user PIN and version
    await tx.user.update({
      where: { id: user.id },
      data: {
        pinHash: newPinHash,
        pinVersion: nextPinVersion,
        pinSetAt: now,
        pinLockedUntil: null,
      },
    });

    // Revoke all OTHER sessions except currentSessionId
    if (input.currentSessionId) {
      await tx.authSession.updateMany({
        where: {
          userId: user.id,
          id: { not: input.currentSessionId },
          revokedAt: null,
        },
        data: {
          revokedAt: now,
        },
      });
    }

    // Record audit log
    await tx.auditLog.create({
      data: {
        actorUserId: user.id,
        action: 'PIN_CHANGED',
        targetType: 'USER',
        targetId: user.id,
        result: 'SUCCESS',
        requestId: input.requestId ?? null,
        ipHash: input.ipHash ?? null,
        userAgentHash: input.userAgentHash ?? null,
        metadata: {
          previousPinVersion: user.pinVersion,
          newPinVersion: nextPinVersion,
        },
      },
    });

    // Emit outbox event
    await emitOutboxEvent(tx, {
      aggregateType: 'USER',
      aggregateId: user.id,
      eventType: 'PIN_CHANGED',
      payload: {
        userId: user.id,
        pinVersion: nextPinVersion,
        changedAt: now.toISOString(),
      },
    });
  });

  return {
    changedAt: now.toISOString(),
  };
}
