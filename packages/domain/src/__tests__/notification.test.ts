import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '@repo/database';
import { randomUUID } from 'node:crypto';
import {
  createNotification,
  listNotifications,
  getUnreadNotificationCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
} from '../notification/notification.service.js';

describe('Notification Domain Service (Part 4)', () => {
  let testUserId: string;

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: {
        name: 'Notif Test User',
        email: `notif_test_${Date.now()}@example.com`,
        normalizedEmail: `notif_test_${Date.now()}@example.com`,
        status: 'PENDING_PIN',
      },
    });
    testUserId = user.id;
  });

  afterAll(async () => {
    if (testUserId) {
      await prisma.notification.deleteMany({ where: { userId: testUserId } });
      await prisma.user.delete({ where: { id: testUserId } });
    }
  });

  it('1. should idempotently create notifications without duplicating unread rows', async () => {
    const dedupKey = `transfer:test:${randomUUID()}`;

    const notif1 = await createNotification({
      userId: testUserId,
      type: 'MONEY_RECEIVED',
      title: 'Money Received',
      body: 'You received ৳50.00',
      deduplicationKey: dedupKey,
    });

    expect(notif1.id).toBeDefined();
    expect(notif1.readAt).toBeNull();

    // Duplicate creation with same key should return the existing row
    const notif2 = await createNotification({
      userId: testUserId,
      type: 'MONEY_RECEIVED',
      title: 'Money Received (Duplicate)',
      body: 'You received ৳50.00',
      deduplicationKey: dedupKey,
    });

    expect(notif2.id).toBe(notif1.id);
  });

  it('2. should accurately report unread count and support keyset cursor pagination', async () => {
    // Add 3 more notifications
    for (let i = 1; i <= 3; i++) {
      await createNotification({
        userId: testUserId,
        type: 'MONEY_SENT',
        title: `Money Sent ${i}`,
        body: `You sent ৳${i * 10}.00`,
        deduplicationKey: `sent:test:${randomUUID()}`,
      });
    }

    const unreadCount = await getUnreadNotificationCount(testUserId);
    expect(unreadCount).toBeGreaterThanOrEqual(4);

    // Keyset pagination: page 1 (limit 2)
    const page1 = await listNotifications({
      userId: testUserId,
      limit: 2,
    });

    expect(page1.items.length).toBe(2);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).toBeDefined();

    // Keyset pagination: page 2
    const page2 = await listNotifications({
      userId: testUserId,
      cursor: page1.nextCursor!,
      limit: 2,
    });

    expect(page2.items.length).toBeGreaterThan(0);
    expect(page2.items[0]!.notificationId).not.toBe(page1.items[0]!.notificationId);
  });

  it('3. should mark a single notification as read idempotently', async () => {
    const notif = await createNotification({
      userId: testUserId,
      type: 'MONEY_REQUESTED',
      title: 'Request',
      body: 'Someone requested money',
      deduplicationKey: `req:test:${randomUUID()}`,
    });

    const readRes1 = await markNotificationAsRead(notif.id, testUserId);
    expect(readRes1.notificationId).toBe(notif.id);
    expect(readRes1.readAt).toBeDefined();

    // Second mark-as-read should be idempotent
    const readRes2 = await markNotificationAsRead(notif.id, testUserId);
    expect(readRes2.readAt).toBe(readRes1.readAt);
  });

  it('4. should mark all unread notifications as read', async () => {
    const result = await markAllNotificationsAsRead(testUserId);
    expect(result.updatedCount).toBeGreaterThanOrEqual(0);

    const remainingUnread = await getUnreadNotificationCount(testUserId);
    expect(remainingUnread).toBe(0);
  });
});
