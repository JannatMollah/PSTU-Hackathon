/**
 * Notification Outbox Consumer (PRD §13.2, §18.2, Part 4 §4.6.2).
 *
 * Consumes Outbox events, creates idempotent notification rows, and forwards
 * real-time events to the SSE broadcaster.
 */
import type { OutboxEvent } from '@repo/database';
import { poishaToBdt } from '@repo/utils';
import { createNotification } from './notification.service.js';

export type SseBroadcaster = (userId: string, eventName: string, data: Record<string, unknown>) => void;

let sseBroadcaster: SseBroadcaster | null = null;

export function setSseBroadcaster(broadcaster: SseBroadcaster | null): void {
  sseBroadcaster = broadcaster;
}

export function getSseBroadcaster(): SseBroadcaster | null {
  return sseBroadcaster;
}

export async function handleOutboxNotificationEvent(event: OutboxEvent): Promise<void> {
  const payload = event.payload as Record<string, any>;

  switch (event.eventType) {
    case 'TRANSFER_COMPLETED': {
      const {
        transactionId,
        reference,
        senderUserId,
        recipientUserId,
        amountPoisha,
        senderEmail,
        recipientEmail,
        senderBalancePoisha,
        recipientBalancePoisha,
      } = payload;

      const amountBdt = poishaToBdt(BigInt(amountPoisha));

      // 1. Recipient notification (MONEY_RECEIVED)
      if (recipientUserId) {
        const notif = await createNotification({
          userId: recipientUserId,
          type: 'MONEY_RECEIVED',
          title: 'Money Received',
          body: `You received ৳${amountBdt} from ${senderEmail ?? 'another user'}.`,
          entityType: 'TRANSACTION',
          entityId: transactionId,
          deduplicationKey: `transfer:received:${transactionId}`,
        });

        if (sseBroadcaster) {
          sseBroadcaster(recipientUserId, 'notification.created', {
            notificationId: notif.id,
            type: notif.type,
            title: notif.title,
            body: notif.body,
            createdAt: notif.createdAt.toISOString(),
          });

          if (recipientBalancePoisha) {
            sseBroadcaster(recipientUserId, 'balance.updated', {
              userId: recipientUserId,
              reference,
              newBalancePoisha: recipientBalancePoisha,
              occurredAt: notif.createdAt.toISOString(),
            });
          }
        }
      }

      // 2. Sender notification (MONEY_SENT)
      if (senderUserId) {
        const notif = await createNotification({
          userId: senderUserId,
          type: 'MONEY_SENT',
          title: 'Money Sent',
          body: `You sent ৳${amountBdt} to ${recipientEmail ?? 'recipient'}.`,
          entityType: 'TRANSACTION',
          entityId: transactionId,
          deduplicationKey: `transfer:sent:${transactionId}`,
        });

        if (sseBroadcaster) {
          sseBroadcaster(senderUserId, 'notification.created', {
            notificationId: notif.id,
            type: notif.type,
            title: notif.title,
            body: notif.body,
            createdAt: notif.createdAt.toISOString(),
          });

          if (senderBalancePoisha) {
            sseBroadcaster(senderUserId, 'balance.updated', {
              userId: senderUserId,
              reference,
              newBalancePoisha: senderBalancePoisha,
              occurredAt: notif.createdAt.toISOString(),
            });
          }
        }
      }
      break;
    }

    case 'INITIAL_FUNDING': {
      const { transactionId, reference, userId, amountPoisha, balancePoisha } = payload;
      const amountBdt = poishaToBdt(BigInt(amountPoisha ?? '10000000'));

      const notif = await createNotification({
        userId,
        type: 'MONEY_RECEIVED',
        title: 'Demo Balance Credited',
        body: `Your wallet has been funded with ৳${amountBdt} initial balance.`,
        entityType: transactionId ? 'TRANSACTION' : null,
        entityId: transactionId ?? null,
        deduplicationKey: `funding:${transactionId ?? userId}`,
      });

      if (sseBroadcaster) {
        sseBroadcaster(userId, 'notification.created', {
          notificationId: notif.id,
          type: notif.type,
          title: notif.title,
          body: notif.body,
          createdAt: notif.createdAt.toISOString(),
        });

        if (balancePoisha) {
          sseBroadcaster(userId, 'balance.updated', {
            userId,
            reference,
            newBalancePoisha: balancePoisha,
            occurredAt: notif.createdAt.toISOString(),
          });
        }
      }
      break;
    }

    case 'MONEY_REQUEST_CREATED': {
      const { requestId, requesterUserId, payerUserId, requesterEmail, amountPoisha } = payload;
      const amountBdt = poishaToBdt(BigInt(amountPoisha));

      const notif = await createNotification({
        userId: payerUserId,
        type: 'MONEY_REQUESTED',
        title: 'Money Request Received',
        body: `${requesterEmail ?? 'A user'} requested ৳${amountBdt} from you.`,
        entityType: 'MONEY_REQUEST',
        entityId: requestId,
        deduplicationKey: `request:created:${requestId}`,
      });

      if (sseBroadcaster) {
        sseBroadcaster(payerUserId, 'notification.created', {
          notificationId: notif.id,
          type: notif.type,
          title: notif.title,
          body: notif.body,
          createdAt: notif.createdAt.toISOString(),
        });
      }
      break;
    }

    case 'REQUEST_ACCEPTED':
    case 'MONEY_REQUEST_ACCEPTED': {
      const {
        requestId,
        transactionId,
        reference,
        requesterUserId,
        payerUserId,
        payerEmail,
        amountPoisha,
        senderBalancePoisha,
        receiverBalancePoisha,
      } = payload;
      const amountBdt = poishaToBdt(BigInt(amountPoisha));

      // Notify requester that payment was received
      const notif = await createNotification({
        userId: requesterUserId,
        type: 'REQUEST_ACCEPTED',
        title: 'Money Request Paid',
        body: `${payerEmail ?? 'Recipient'} paid your request of ৳${amountBdt}.`,
        entityType: 'MONEY_REQUEST',
        entityId: requestId,
        deduplicationKey: `request:accepted:${requestId}`,
      });

      if (sseBroadcaster) {
        sseBroadcaster(requesterUserId, 'notification.created', {
          notificationId: notif.id,
          type: notif.type,
          title: notif.title,
          body: notif.body,
          createdAt: notif.createdAt.toISOString(),
        });

        if (receiverBalancePoisha) {
          sseBroadcaster(requesterUserId, 'balance.updated', {
            userId: requesterUserId,
            reference,
            newBalancePoisha: receiverBalancePoisha,
            occurredAt: notif.createdAt.toISOString(),
          });
        }

        if (senderBalancePoisha) {
          sseBroadcaster(payerUserId, 'balance.updated', {
            userId: payerUserId,
            reference,
            newBalancePoisha: senderBalancePoisha,
            occurredAt: notif.createdAt.toISOString(),
          });
        }
      }
      break;
    }

    case 'REQUEST_DECLINED':
    case 'MONEY_REQUEST_DECLINED': {
      const { requestId, requesterUserId, payerEmail, reason } = payload;

      const reasonText = reason ? ` Reason: "${reason}"` : '';
      const notif = await createNotification({
        userId: requesterUserId,
        type: 'REQUEST_DECLINED',
        title: 'Money Request Declined',
        body: `${payerEmail ?? 'The recipient'} declined your money request.${reasonText}`,
        entityType: 'MONEY_REQUEST',
        entityId: requestId,
        deduplicationKey: `request:declined:${requestId}`,
      });

      if (sseBroadcaster) {
        sseBroadcaster(requesterUserId, 'notification.created', {
          notificationId: notif.id,
          type: notif.type,
          title: notif.title,
          body: notif.body,
          createdAt: notif.createdAt.toISOString(),
        });
      }
      break;
    }

    case 'REQUEST_CANCELLED':
    case 'MONEY_REQUEST_CANCELLED': {
      const { requestId, payerUserId, requesterEmail } = payload;

      const notif = await createNotification({
        userId: payerUserId,
        type: 'REQUEST_CANCELLED',
        title: 'Money Request Cancelled',
        body: `${requesterEmail ?? 'The requester'} cancelled their money request.`,
        entityType: 'MONEY_REQUEST',
        entityId: requestId,
        deduplicationKey: `request:cancelled:${requestId}`,
      });

      if (sseBroadcaster) {
        sseBroadcaster(payerUserId, 'notification.created', {
          notificationId: notif.id,
          type: notif.type,
          title: notif.title,
          body: notif.body,
          createdAt: notif.createdAt.toISOString(),
        });
      }
      break;
    }

    case 'REQUEST_EXPIRED':
    case 'MONEY_REQUEST_EXPIRED': {
      const { requestId, requesterUserId, payerUserId, reference } = payload;

      if (requesterUserId) {
        await createNotification({
          userId: requesterUserId,
          type: 'REQUEST_EXPIRED',
          title: 'Money Request Expired',
          body: `Your money request (${reference ?? 'REQ'}) has expired after 7 days.`,
          entityType: 'MONEY_REQUEST',
          entityId: requestId,
          deduplicationKey: `request:expired:${requestId}:${requesterUserId}`,
        });
      }

      if (payerUserId) {
        await createNotification({
          userId: payerUserId,
          type: 'REQUEST_EXPIRED',
          title: 'Money Request Expired',
          body: `A money request (${reference ?? 'REQ'}) sent to you has expired.`,
          entityType: 'MONEY_REQUEST',
          entityId: requestId,
          deduplicationKey: `request:expired:${requestId}:${payerUserId}`,
        });
      }
      break;
    }

    case 'PIN_CHANGED': {
      const { userId, pinVersion } = payload;

      const notif = await createNotification({
        userId,
        type: 'SECURITY_PIN_CHANGED',
        title: 'Security Alert: PIN Changed',
        body: 'Your wallet PIN was successfully changed. All other sessions have been revoked for your security.',
        entityType: 'USER',
        entityId: userId,
        deduplicationKey: `pin:changed:${userId}:${pinVersion}`,
      });

      if (sseBroadcaster) {
        sseBroadcaster(userId, 'notification.created', {
          notificationId: notif.id,
          type: notif.type,
          title: notif.title,
          body: notif.body,
          createdAt: notif.createdAt.toISOString(),
        });
      }
      break;
    }

    case 'PIN_RESET_COMPLETED': {
      const { userId, pinVersion } = payload;

      const notif = await createNotification({
        userId,
        type: 'SECURITY_PIN_RESET',
        title: 'Security Alert: PIN Reset',
        body: 'Your wallet PIN was successfully reset. All active sessions have been signed out.',
        entityType: 'USER',
        entityId: userId,
        deduplicationKey: `pin:reset:${userId}:${pinVersion}`,
      });

      if (sseBroadcaster) {
        sseBroadcaster(userId, 'notification.created', {
          notificationId: notif.id,
          type: notif.type,
          title: notif.title,
          body: notif.body,
          createdAt: notif.createdAt.toISOString(),
        });
      }
      break;
    }

    default:
      // Unknown event type, no-op
      break;
  }
}
