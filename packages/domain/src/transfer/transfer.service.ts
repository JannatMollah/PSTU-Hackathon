/**
 * Transfer Domain Service (PRD §9.2, §11, §12, Part 3 §3.2, §3.6.2).
 *
 * Implements the 12-step atomic transfer procedure:
 * Idempotency -> Recipient resolution -> Self-transfer guard -> Ascending wallet locks
 * -> Post-lock balance check -> TXN reference -> Financial transaction & balanced entries
 * -> Balance projection updates -> Audit & outbox -> Idempotency complete.
 */
import { withTx, prisma } from '@repo/database';
import { Errors, AppError } from '@repo/utils';
import { postFinancialTransaction } from '../ledger/ledger.service.js';
import { lockWalletsByUserIds, assertSufficientBalance, updateWalletBalances } from '../wallet/wallet.service.js';
import { claimIdempotency, completeIdempotency } from '../idempotency/idempotency.service.js';
import { emitOutboxEvent } from '../outbox/outbox-relay.service.js';

export interface TransferInput {
  senderUserId: string;
  recipientEmail: string;
  amountPoisha: bigint;
  currency?: string;
  note?: string | null;
  idempotencyKey: string;
  requestId?: string;
  correlationId?: string;
  ipHash?: string;
  userAgentHash?: string;
}

export interface TransferResultData {
  transactionId: string;
  reference: string;
  status: string;
  direction: 'OUTGOING' | 'INCOMING';
  amountPoisha: string;
  currency: string;
  note: string | null;
  senderBalancePoisha: string;
  recipientBalancePoisha?: string;
  createdAt: string;
}

export interface TransferResult {
  data: TransferResultData;
  replayed: boolean;
  statusCode: number;
}

/**
 * Executes an atomic peer-to-peer transfer.
 */
export async function executeTransfer(input: TransferInput): Promise<TransferResult> {
  const currency = input.currency ?? 'BDT';
  const normalizedRecipientEmail = input.recipientEmail.trim().toLowerCase();

  return withTx(async (tx) => {
    // 1. Resolve sender and recipient before locking
    const [senderUser, recipientUser] = await Promise.all([
      tx.user.findUnique({ where: { id: input.senderUserId } }),
      tx.user.findUnique({ where: { normalizedEmail: normalizedRecipientEmail } }),
    ]);

    if (!senderUser) {
      throw new AppError('Sender account not found.', 404, {
        code: 'NOT_FOUND',
      });
    }

    if (!recipientUser) {
      throw new AppError('Recipient with this email was not found.', 404, {
        code: 'NOT_FOUND',
      });
    }

    if (recipientUser.status !== 'ACTIVE') {
      throw new AppError('Recipient account is not active.', 409, {
        code: 'STATE_CONFLICT',
      });
    }

    // 2. Self-transfer check
    if (recipientUser.id === input.senderUserId) {
      throw new AppError('Cannot transfer money to yourself.', 422, {
        code: 'SELF_TRANSFER',
      });
    }

    // 3. Idempotency claim
    const canonicalInput = {
      operation: 'transfer',
      route: '/api/v1/transfers',
      userId: input.senderUserId,
      recipientId: recipientUser.id,
      requestId: null,
      currency,
      amountPoisha: input.amountPoisha,
      note: input.note ?? null,
    };

    const idempotencyClaim = await claimIdempotency(tx, {
      userId: input.senderUserId,
      operation: 'TRANSFER',
      key: input.idempotencyKey,
      canonicalInput,
    });

    if (idempotencyClaim.replayed) {
      return {
        data: idempotencyClaim.responseBody as TransferResultData,
        replayed: true,
        statusCode: idempotencyClaim.responseStatus,
      };
    }

    // 4. Deterministic wallet row locks in ascending wallet ID order
    const lockedWallets = await lockWalletsByUserIds(
      tx,
      [input.senderUserId, recipientUser.id],
      { requireActive: true },
    );

    const senderWallet = lockedWallets.find((w) => w.userId === input.senderUserId);
    const recipientWallet = lockedWallets.find((w) => w.userId === recipientUser.id);

    if (!senderWallet || !recipientWallet) {
      throw Errors.internal('Failed to acquire required wallet locks.');
    }

    // 5. Post-lock balance validation
    assertSufficientBalance(senderWallet, input.amountPoisha);

    // 6. Post financial transaction & 2 balanced ledger entries
    const postResult = await postFinancialTransaction(tx, {
      type: 'P2P_TRANSFER',
      amountPoisha: input.amountPoisha,
      currency,
      payerWalletId: senderWallet.id,
      payeeWalletId: recipientWallet.id,
      initiatedByUserId: input.senderUserId,
      beneficiaryUserId: null,
      moneyRequestId: null,
      note: input.note ?? null,
      entries: [
        {
          ledgerAccountId: senderWallet.ledgerAccountId,
          side: 'DEBIT',
          amountPoisha: input.amountPoisha,
        },
        {
          ledgerAccountId: recipientWallet.ledgerAccountId,
          side: 'CREDIT',
          amountPoisha: input.amountPoisha,
        },
      ],
    });

    // 7. Update wallet projection balances
    const newSenderBalance = senderWallet.availableBalancePoisha - input.amountPoisha;
    const newRecipientBalance = recipientWallet.availableBalancePoisha + input.amountPoisha;

    await updateWalletBalances(tx, [
      { walletId: senderWallet.id, deltaPoisha: -input.amountPoisha },
      { walletId: recipientWallet.id, deltaPoisha: input.amountPoisha },
    ]);

    // 8. Insert audit log
    await tx.auditLog.create({
      data: {
        actorUserId: input.senderUserId,
        action: 'TRANSFER_COMPLETED',
        targetType: 'FINANCIAL_TRANSACTION',
        targetId: postResult.transaction.id,
        result: 'SUCCESS',
        requestId: input.requestId ?? null,
        correlationId: input.correlationId ?? null,
        ipHash: input.ipHash ?? null,
        userAgentHash: input.userAgentHash ?? null,
        metadata: {
          reference: postResult.reference,
          senderUserId: input.senderUserId,
          recipientUserId: recipientUser.id,
          amountPoisha: input.amountPoisha.toString(),
          currency,
          note: input.note ?? null,
          createdAt: postResult.transaction.createdAt.toISOString(),
        },
      },
    });

    await emitOutboxEvent(tx, {
      aggregateType: 'FINANCIAL_TRANSACTION',
      aggregateId: postResult.transaction.id,
      eventType: 'TRANSFER_COMPLETED',
      payload: {
        transactionId: postResult.transaction.id,
        reference: postResult.reference,
        senderUserId: input.senderUserId,
        recipientUserId: recipientUser.id,
        senderEmail: senderUser.email,
        recipientEmail: recipientUser.email,
        amountPoisha: input.amountPoisha.toString(),
        currency,
        note: input.note ?? null,
        senderBalancePoisha: newSenderBalance.toString(),
        recipientBalancePoisha: newRecipientBalance.toString(),
        occurredAt: postResult.transaction.createdAt.toISOString(),
      },
    });

    const resultData: TransferResultData = {
      transactionId: postResult.transaction.id,
      reference: postResult.reference,
      status: 'COMPLETED',
      direction: 'OUTGOING',
      amountPoisha: input.amountPoisha.toString(),
      currency,
      note: input.note ?? null,
      senderBalancePoisha: newSenderBalance.toString(),
      createdAt: postResult.transaction.createdAt.toISOString(),
    };

    // 10. Complete idempotency
    await completeIdempotency(
      tx,
      idempotencyClaim.idempotencyKeyId,
      201,
      resultData,
      postResult.transaction.id,
    );

    return {
      data: resultData,
      replayed: false,
      statusCode: 201,
    };
  });
}
