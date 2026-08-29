/**
 * Current User Profile Routes (PRD §14.2).
 *
 * Implements:
 * - GET /api/v1/me (active or onboarding session)
 * - PATCH /api/v1/me (active user only)
 */

import { Router, type IRouter, type Request, type Response, type NextFunction } from 'express';
import { updateMeSchema } from '@repo/validation';
import { prisma } from '@repo/database';
import { Errors } from '@repo/utils';
import { requireAuth, requireOnboarding } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { generalApiLimiter } from '../middleware/rate-limit.js';

export const meRouter: IRouter = Router();

/**
 * GET /api/v1/me
 *
 * Returns current authenticated user profile (accessible by both onboarding and active sessions).
 */
meRouter.get(
  '/',
  generalApiLimiter,
  requireOnboarding,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = req.user;
      if (!user) {
        throw Errors.unauthenticated('User context not found.');
      }

      res.json({
        data: {
          id: user.id,
          name: user.name,
          email: user.email,
          avatarUrl: user.avatarUrl,
          status: user.status,
          pinConfigured: user.status === 'ACTIVE' && user.pinHash !== null,
          createdAt: user.createdAt.toISOString(),
        },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * PATCH /api/v1/me
 *
 * Updates profile display name for active users. Email remains immutable.
 */
meRouter.patch(
  '/',
  generalApiLimiter,
  requireAuth,
  validateBody(updateMeSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = req.user;
      if (!user) {
        throw Errors.unauthenticated('User context not found.');
      }

      const { name } = req.body as { name: string };

      const updatedUser = await prisma.user.update({
        where: { id: user.id },
        data: { name: name.trim() },
      });

      res.json({
        data: {
          id: updatedUser.id,
          name: updatedUser.name,
          email: updatedUser.email,
          avatarUrl: updatedUser.avatarUrl,
          status: updatedUser.status,
          pinConfigured: updatedUser.status === 'ACTIVE' && updatedUser.pinHash !== null,
          createdAt: updatedUser.createdAt.toISOString(),
        },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  },
);
