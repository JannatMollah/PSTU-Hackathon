/**
 * Notifications REST API Routes (PRD §13.2, §14.6, Part 4 §4.4).
 */
import { Router, type IRouter, type Request, type Response, type NextFunction } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { validateQuery, validateParams } from '../middleware/validate.js';
import {
  listNotificationsQuerySchema,
  notificationIdParamSchema,
} from '@repo/validation';
import {
  listNotifications,
  getUnreadNotificationCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
} from '@repo/domain';

export const notificationsRouter: IRouter = Router();

notificationsRouter.use(requireAuth);

/**
 * GET /api/v1/notifications
 * Lists notifications with keyset cursor pagination.
 */
notificationsRouter.get(
  '/',
  validateQuery(listNotificationsQuerySchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user!;
      const query = req.query as Record<string, string | undefined>;

      const result = await listNotifications({
        userId: user.id,
        cursor: query['cursor'],
        limit: query['limit'] ? parseInt(query['limit'], 10) : undefined,
      });

      res.json({
        data: result,
        meta: {
          requestId: req.requestId,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /api/v1/notifications/unread-count
 * Returns the count of unread notifications for the active user.
 */
notificationsRouter.get(
  '/unread-count',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user!;
      const unreadCount = await getUnreadNotificationCount(user.id);

      res.json({
        data: {
          unreadCount,
        },
        meta: {
          requestId: req.requestId,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * PATCH /api/v1/notifications/:notificationId/read
 * Marks a single notification as read (idempotent, owner-only).
 */
notificationsRouter.patch(
  '/:notificationId/read',
  validateParams(notificationIdParamSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user!;
      const notificationId = String(req.params['notificationId']);

      const result = await markNotificationAsRead(notificationId, user.id);

      res.json({
        data: result,
        meta: {
          requestId: req.requestId,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/v1/notifications/read-all
 * Marks all unread notifications as read for the active user.
 */
notificationsRouter.post(
  '/read-all',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user!;
      const result = await markAllNotificationsAsRead(user.id);

      res.json({
        data: result,
        meta: {
          requestId: req.requestId,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);
