/**
 * Onboarding and PIN Setup Orchestration Service (PRD §6.2, §9.3, §14.3, §16.4).
 *
 * Implements the atomic transaction combining:
 * - Idempotency locking and deduplication
 * - Argon2id PIN hashing with lockout policy validation
 * - Wallet and liability ledger account creation
 * - Exactly-once INITIAL_FUNDING posting (10,000,000 poisha / ৳100,000)
 * - User activation (status -> ACTIVE, pin_version = 1)
 * - Session promotion (ONBOARDING -> APPLICATION)
 * - Audit and outbox event publishing
 */

import { withTx, type Prisma } from '@repo/database';
import { ENV } from '@repo/config';
import { hashPin, validatePinPolicy } from '@repo/auth';
import { Errors, fingerprintOperation } from '@repo/utils';
import { createWalletForUser } from '../wallet/wallet.factory.js';
import { postInitialFunding } from '../ledger/funding.service.js';
import type { RequestInfo } from '../auth/session.service.js';

export interface SetupPinInput {
  userId: string;
  sessionId: string;
  pin: string;
  confirmPin: string;
  idempotencyKey: string;
  reqInfo?: RequestInfo;
}

export interface PinSetupResponseData {
  initialFundingReference: string;
  balancePoisha: string;
  currency: string;
}

/**
 * Orchestrates PIN setup and initial demo funding in a single interactive transaction.
 */
export async function setupPinAndFundWallet(
  input: SetupPinInput,
): Promise<PinSetupResponseData> {
  const { userId, sessionId, pin, confirmPin, idempotencyKey, reqInfo } = input;

  if (pin !== confirmPin) {
    throw Errors.validation('PIN and confirmation PIN do not match.', {
      confirmPin: 'PINs do not match',
    });
  }

  const policy = validatePinPolicy(pin);
  if (!policy.valid) {
    throw Errors.validation(policy.error ?? 'Invalid PIN.', {
      pin: policy.error ?? 'PIN does not meet security requirements',
    });
  }

  return withTx(async (tx: Prisma.TransactionClient) => {
    const now = new Date();

    // ─── 1. Idempotency Check & Claim ──────────────────────────────────
    const existingKey = await tx.idempotencyKey.findUnique({
      where: {
        userId_operation_key: {
          userId,
          operation: 'PIN_SETUP',
          key: idempotencyKey,
        },
      },
    });

    if (existingKey) {
      if (existingKey.status === 'COMPLETED' && existingKey.responseBody) {
        return existingKey.responseBody as unknown as PinSetupResponseData;
      }
      if (existingKey.status === 'PROCESSING') {
        throw Errors.idempotencyInProgress('PIN setup operation is currently in progress.');
      }
      throw Errors.idempotencyConflict('Idempotency key has failed in a previous attempt.');
    }

    const requestHash = fingerprintOperation({
      operation: 'PIN_SETUP',
      route: '/api/v1/security/pin/setup',
      userId,
      currency: 'BDT',
      amountPoisha: 10_000_000n,
    });

    // 90 days expiry for idempotency keys
    const expiresAt = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);

    const idempotencyRecord = await tx.idempotencyKey.create({
      data: {
        userId,
        operation: 'PIN_SETUP',
        key: idempotencyKey,
        requestHash,
        status: 'PROCESSING',
        expiresAt,
      },
    });

    // ─── 2. User & Lockout State Verification ──────────────────────────
    const user = await tx.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw Errors.notFound('User account not found.');
    }

    if (user.pinLockedUntil && user.pinLockedUntil.getTime() > now.getTime()) {
      throw Errors.pinLocked();
    }

    if (user.status === 'ACTIVE' && user.pinHash !== null) {
      // If already active, return the existing funding transaction
      const existingFunding = await tx.financialTransaction.findFirst({
        where: {
          beneficiaryUserId: userId,
          type: 'INITIAL_FUNDING',
        },
      });

      if (existingFunding) {
        const replayData: PinSetupResponseData = {
          initialFundingReference: existingFunding.reference,
          balancePoisha: '10000000',
          currency: 'BDT',
        };

        await tx.idempotencyKey.update({
          where: { id: idempotencyRecord.id },
          data: {
            status: 'COMPLETED',
            responseStatus: 200,
            responseBody: replayData as unknown as Prisma.InputJsonValue,
            financialTransactionId: existingFunding.id,
          },
        });

        return replayData;
      }

      throw Errors.conflict('PIN is already configured.');
    }

    // ─── 3. Hash PIN with Argon2id + Server Pepper ─────────────────────
    const pepper = ENV.PIN_PEPPER || 'dev_secret_pin_pepper_salt_string_32bytes!';
    const pinHash = await hashPin(pin, pepper);

    // ─── 4. Create Wallet & Ledger Liability Account ───────────────────
    const { wallet, ledgerAccount } = await createWalletForUser(tx, userId, 'BDT');

    // ─── 5. Post INITIAL_FUNDING (10,000,000 poisha / ৳100,000) ───────
    const funding = await postInitialFunding(tx, {
      beneficiaryUserId: userId,
      payeeWalletId: wallet.id,
      payeeLedgerAccountId: ledgerAccount.id,
      currency: 'BDT',
    });

    // ─── 6. Activate User (status -> ACTIVE, pin_version = 1) ───────────
    await tx.user.update({
      where: { id: userId },
      data: {
        status: 'ACTIVE',
        pinHash,
        pinAlgorithm: 'argon2id',
        pinVersion: 1,
        pinSetAt: now,
        pinLockedUntil: null,
      },
    });

    // ─── 7. Promote Onboarding Session to Application Session ──────────
    await tx.authSession.updateMany({
      where: {
        id: sessionId,
        userId,
      },
      data: {
        sessionType: 'APPLICATION',
        pinVersion: 1,
        lastUsedAt: now,
      },
    });

    // ─── 8. Record Audit Log & Outbox Event ────────────────────────────
    await tx.auditLog.create({
      data: {
        actorUserId: userId,
        action: 'PIN_SETUP',
        targetType: 'USER',
        targetId: userId,
        result: 'SUCCESS',
        requestId: reqInfo?.requestId,
        ipHash: reqInfo?.ipHash,
        userAgentHash: reqInfo?.userAgentHash,
        metadata: {
          walletId: wallet.id,
          fundingReference: funding.reference,
        },
      },
    });

    await tx.outboxEvent.create({
      data: {
        aggregateType: 'USER',
        aggregateId: userId,
        eventType: 'INITIAL_FUNDING',
        payload: {
          userId,
          walletId: wallet.id,
          reference: funding.reference,
          amountPoisha: '10000000',
          currency: 'BDT',
        },
      },
    });

    // ─── 9. Finalize Idempotency Record ────────────────────────────────
    const responseData: PinSetupResponseData = {
      initialFundingReference: funding.reference,
      balancePoisha: '10000000',
      currency: 'BDT',
    };

    await tx.idempotencyKey.update({
      where: { id: idempotencyRecord.id },
      data: {
        status: 'COMPLETED',
        responseStatus: 201,
        responseBody: responseData as unknown as Prisma.InputJsonValue,
        financialTransactionId: funding.transaction.id,
      },
    });

    return responseData;
  });
}
