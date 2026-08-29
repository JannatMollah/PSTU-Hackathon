/**
 * Validation schemas for Notifications (PRD §13.2, §14.6, Part 4 §4.5).
 */
import { z } from 'zod';

export const listNotificationsQuerySchema = z.object({
  cursor: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;

export const notificationIdParamSchema = z.object({
  notificationId: z.string().uuid('Invalid notification ID format'),
});

export type NotificationIdParam = z.infer<typeof notificationIdParamSchema>;
