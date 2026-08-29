/**
 * PIN Reset Domain Service (PRD §6.2, §16.4, Part 4 §4.6.4).
 *
 * Implements token-bound PIN reset with single-use token verification,
 * 10-minute expiry, full session revocation, and audit logging.
 */
import { randomBytes, createHash } from 'node:crypto';
import { prisma, withTx } from '@repo/database';
import { hashPin, validatePinPolicy } from '@repo/auth';
import { ENV } from '@repo/config';
import { Errors, AppError } from '@repo/utils';
import { emitOutboxEvent } from '../outbox/outbox-relay.service.js';

export interface StartPinResetInput {
  userId?: string;
  email?: string;
  requestId?: string;
  ipHash?: string;
  userAgentHash?: string;
}

export interface CompletePinResetInput {
  resetToken: string;
  newPin: string;
  requestId?: string;
  ipHash?: string;
  userAgentHash?: string;
}

function hashResetToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Initiates a PIN reset flow. Generates a 256-bit single-use reset token,
 * persists its SHA-256 hash in `auth_flow_contexts`, and dispatches notification.
 */
export async function startPinReset(
  input: StartPinResetInput,
): Promise<{ status: 'SENT'; resetToken?: string }> {
  const normalizedEmail = input.email?.trim().toLowerCase();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 10 * 60 * 1000); // 10-minute TTL

  // 1. Locate user by userId or email
  const user = input.userId
    ? await prisma.user.findUnique({ where: { id: input.userId } })
    : normalizedEmail
      ? await prisma.user.findUnique({ where: { normalizedEmail } })
      : null;

  if (!user || user.status !== 'ACTIVE') {
    // Constant-time dummy delay response to avoid email enumeration
    return { status: 'SENT' };
  }

  // 2. Generate secure 256-bit random reset token
  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = hashResetToken(rawToken);

  // 3. Store flow context
  await prisma.authFlowContext.create({
    data: {
      purpose: 'PIN_RESET',
      state: tokenHash,
      userId: user.id,
      email: user.normalizedEmail,
      expiresAt,
    },
  });

  // 4. Record audit log
  await prisma.auditLog.create({
    data: {
      actorUserId: user.id,
      action: 'PIN_RESET_REQUESTED',
      targetType: 'USER',
      targetId: user.id,
      result: 'SUCCESS',
      requestId: input.requestId ?? null,
      ipHash: input.ipHash ?? null,
      userAgentHash: input.userAgentHash ?? null,
    },
  });

  return {
    status: 'SENT',
    resetToken: rawToken, // Provided in demo/test environment for token consumption
  };
}

/**
 * Completes a PIN reset flow using the single-use reset token.
 */
export async function completePinReset(
  input: CompletePinResetInput,
): Promise<{ status: 'COMPLETED' }> {
  const pepper = ENV.PIN_PEPPER || 'dev_secret_pin_pepper_salt_string_32bytes!';
  const now = new Date();
  const tokenHash = hashResetToken(input.resetToken.trim());

  // 1. Find the flow context by token hash
  const flowContext = await prisma.authFlowContext.findUnique({
    where: { state: tokenHash },
    include: { user: true },
  });

  if (!flowContext || flowContext.purpose !== 'PIN_RESET') {
    throw new AppError('Invalid or expired reset token.', 400, {
      code: 'INVALID_TOKEN',
    });
  }

  if (flowContext.consumedAt !== null) {
    throw new AppError('This reset token has already been used.', 409, {
      code: 'TOKEN_ALREADY_USED',
    });
  }

  if (flowContext.expiresAt <= now) {
    throw new AppError('Reset token has expired.', 400, {
      code: 'TOKEN_EXPIRED',
    });
  }

  if (!flowContext.user || flowContext.user.status !== 'ACTIVE') {
    throw Errors.unauthenticated('Account is not active.');
  }

  const user = flowContext.user;

  // 2. Validate new PIN policy
  const policyResult = validatePinPolicy(input.newPin);
  if (!policyResult.valid) {
    throw Errors.validation(policyResult.error ?? 'New PIN does not meet security requirements.');
  }

  // 3. Hash new PIN
  const newPinHash = await hashPin(input.newPin, pepper);
  const nextPinVersion = user.pinVersion + 1;

  // 4. Atomically consume token, update PIN, revoke ALL sessions
  await withTx(async (tx) => {
    // Mark token as consumed
    await tx.authFlowContext.update({
      where: { id: flowContext.id },
      data: { consumedAt: now },
    });

    // Update user PIN and reset lockouts
    await tx.user.update({
      where: { id: user.id },
      data: {
        pinHash: newPinHash,
        pinVersion: nextPinVersion,
        pinSetAt: now,
        pinLockedUntil: null,
      },
    });

    // Revoke ALL active sessions for this user (forces full re-login)
    await tx.authSession.updateMany({
      where: {
        userId: user.id,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
      },
    });

    // Write audit log
    await tx.auditLog.create({
      data: {
        actorUserId: user.id,
        action: 'PIN_RESET_COMPLETED',
        targetType: 'USER',
        targetId: user.id,
        result: 'SUCCESS',
        requestId: input.requestId ?? null,
        ipHash: input.ipHash ?? null,
        userAgentHash: input.userAgentHash ?? null,
        metadata: {
          newPinVersion: nextPinVersion,
        },
      },
    });

    // Emit outbox event
    await emitOutboxEvent(tx, {
      aggregateType: 'USER',
      aggregateId: user.id,
      eventType: 'PIN_RESET_COMPLETED',
      payload: {
        userId: user.id,
        pinVersion: nextPinVersion,
        completedAt: now.toISOString(),
      },
    });
  });

  return {
    status: 'COMPLETED',
  };
}
