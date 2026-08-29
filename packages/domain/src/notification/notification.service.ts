/**
 * Notification Domain Service (PRD §13.2, §14.6, Part 4 §4.6.2).
 *
 * Implements idempotent notification creation, keyset pagination, unread counts,
 * and read state transitions.
 */
import { prisma } from '@repo/database';
import type { Notification, NotificationType } from '@repo/database';
import { Errors } from '@repo/utils';

export interface CreateNotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  entityType?: string | null;
  entityId?: string | null;
  deduplicationKey: string;
}

export interface ListNotificationsInput {
  userId: string;
  cursor?: string;
  limit?: number;
}

export interface NotificationItem {
  notificationId: string;
  type: NotificationType;
  title: string;
  body: string;
  entityType: string | null;
  entityId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface ListNotificationsResult {
  items: NotificationItem[];
  nextCursor: string | null;
  hasMore: boolean;
}

interface DecodedCursor {
  createdAt: string;
  id: string;
}

function encodeCursor(createdAt: Date, id: string): string {
  const payload = JSON.stringify({ createdAt: createdAt.toISOString(), id });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): DecodedCursor | null {
  try {
    const raw = Buffer.from(cursor, 'base64url').toString('utf8');
    const parsed = JSON.parse(raw) as DecodedCursor;
    if (parsed && typeof parsed.createdAt === 'string' && typeof parsed.id === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Creates a notification idempotently using the unique (user_id, deduplication_key) constraint.
 * If a notification with the same deduplication key already exists for this user, returns the existing row.
 */
export async function createNotification(
  input: CreateNotificationInput,
): Promise<Notification> {
  const existing = await prisma.notification.findUnique({
    where: {
      userId_deduplicationKey: {
        userId: input.userId,
        deduplicationKey: input.deduplicationKey,
      },
    },
  });

  if (existing) {
    return existing;
  }

  const entityType = input.entityType && input.entityId ? input.entityType : null;
  const entityId = input.entityType && input.entityId ? input.entityId : null;

  try {
    const notification = await prisma.notification.create({
      data: {
        userId: input.userId,
        type: input.type,
        title: input.title,
        body: input.body,
        entityType,
        entityId,
        deduplicationKey: input.deduplicationKey,
      },
    });

    return notification;
  } catch (err: unknown) {
    // Check if unique constraint raced
    const raced = await prisma.notification.findUnique({
      where: {
        userId_deduplicationKey: {
          userId: input.userId,
          deduplicationKey: input.deduplicationKey,
        },
      },
    });

    if (raced) {
      return raced;
    }

    throw err;
  }
}

/**
 * List notifications for an active user with keyset cursor pagination ordered by (createdAt DESC, id DESC).
 */
export async function listNotifications(
  input: ListNotificationsInput,
): Promise<ListNotificationsResult> {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 100);
  const { userId, cursor } = input;

  let cursorFilter: { createdAt: Date; id: string } | null = null;
  if (cursor) {
    const decoded = decodeCursor(cursor);
    if (decoded) {
      cursorFilter = {
        createdAt: new Date(decoded.createdAt),
        id: decoded.id,
      };
    }
  }

  const rows = await prisma.notification.findMany({
    where: {
      userId,
      ...(cursorFilter
        ? {
            OR: [
              { createdAt: { lt: cursorFilter.createdAt } },
              {
                createdAt: cursorFilter.createdAt,
                id: { lt: cursorFilter.id },
              },
            ],
          }
        : {}),
    },
    orderBy: [
      { createdAt: 'desc' },
      { id: 'desc' },
    ],
    take: limit + 1,
  });

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;

  const nextCursor =
    hasMore && items.length > 0
      ? encodeCursor(items[items.length - 1]!.createdAt, items[items.length - 1]!.id)
      : null;

  return {
    items: items.map((n) => ({
      notificationId: n.id,
      type: n.type,
      title: n.title,
      body: n.body,
      entityType: n.entityType,
      entityId: n.entityId,
      readAt: n.readAt ? n.readAt.toISOString() : null,
      createdAt: n.createdAt.toISOString(),
    })),
    nextCursor,
    hasMore,
  };
}

/**
 * Get count of unread notifications for a user.
 */
export async function getUnreadNotificationCount(userId: string): Promise<number> {
  return prisma.notification.count({
    where: {
      userId,
      readAt: null,
    },
  });
}

/**
 * Mark a single notification as read (idempotent, owner-only).
 */
export async function markNotificationAsRead(
  notificationId: string,
  userId: string,
): Promise<{ notificationId: string; readAt: string }> {
  const existing = await prisma.notification.findUnique({
    where: { id: notificationId },
  });

  if (!existing || existing.userId !== userId) {
    throw Errors.notFound('Notification was not found.');
  }

  if (existing.readAt) {
    return {
      notificationId: existing.id,
      readAt: existing.readAt.toISOString(),
    };
  }

  const now = new Date();
  const updated = await prisma.notification.update({
    where: { id: notificationId },
    data: { readAt: now },
  });

  return {
    notificationId: updated.id,
    readAt: now.toISOString(),
  };
}

/**
 * Mark all unread notifications as read for a user.
 */
export async function markAllNotificationsAsRead(
  userId: string,
): Promise<{ updatedCount: number }> {
  const result = await prisma.notification.updateMany({
    where: {
      userId,
      readAt: null,
    },
    data: {
      readAt: new Date(),
    },
  });

  return {
    updatedCount: result.count,
  };
}
