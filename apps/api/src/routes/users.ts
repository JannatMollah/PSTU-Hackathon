/**
 * User Discovery and Search Endpoints (PRD §14.4, Part 3 §3.4).
 */
import { Router, type IRouter, type Request, type Response, type NextFunction } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { userSearchLimiter } from '../middleware/rate-limit.js';
import { validateQuery } from '../middleware/validate.js';
import { userSearchQuerySchema } from '@repo/validation';
import { prisma } from '@repo/database';

export const usersRouter: IRouter = Router();

usersRouter.use(requireAuth);

/**
 * GET /api/v1/users/search?email=<email>
 * Searches active users by email prefix or exact match.
 * Never exposes balances or private statuses of other users.
 */
usersRouter.get(
  '/search',
  userSearchLimiter,
  validateQuery(userSearchQuerySchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const currentUser = req.user!;
      const emailQuery = String(req.query['email']).trim().toLowerCase();

      // Search active non-self users matching normalized email prefix or exact
      const matches = await prisma.user.findMany({
        where: {
          normalizedEmail: {
            startsWith: emailQuery,
          },
          status: 'ACTIVE',
          id: {
            not: currentUser.id,
          },
        },
        select: {
          id: true,
          name: true,
          email: true,
          avatarUrl: true,
        },
        take: 20,
      });

      res.json({
        data: matches,
        meta: {
          requestId: req.requestId,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);
