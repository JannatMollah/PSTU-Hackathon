/**
 * Money Request Endpoints (PRD §8.3, §14.6, Part 3 §3.4).
 */
import { Router, type IRouter, type Request, type Response, type NextFunction } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { moneyRequestCreateLimiter } from '../middleware/rate-limit.js';
import { validateBody, validateQuery, validateParams } from '../middleware/validate.js';
import {
  createMoneyRequestSchema,
  acceptMoneyRequestSchema,
  declineMoneyRequestSchema,
  listMoneyRequestsQuerySchema,
  moneyRequestIdParamSchema,
} from '@repo/validation';
import {
  createMoneyRequest,
  listMoneyRequests,
  getMoneyRequestById,
  acceptMoneyRequest,
  declineMoneyRequest,
  cancelMoneyRequest,
} from '@repo/domain';
import type { MoneyRequestStatus } from '@repo/database';
import { Errors } from '@repo/utils';

export const moneyRequestsRouter: IRouter = Router();

moneyRequestsRouter.use(requireAuth);

/**
 * POST /api/v1/money-requests
 * Creates a pending money request (7-day TTL).
 */
moneyRequestsRouter.post(
  '/',
  moneyRequestCreateLimiter,
  validateBody(createMoneyRequestSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user!;
      const { recipientEmail, amount, note } = req.body;

      const summary = await createMoneyRequest({
        requesterUserId: user.id,
        recipientEmail,
        amountPoisha: BigInt(amount),
        note: note ?? null,
        requestId: req.requestId,
      });

      res.status(201).json({
        data: summary,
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
 * GET /api/v1/money-requests
 * Lists money requests with lazy expiry and cursor pagination.
 */
moneyRequestsRouter.get(
  '/',
  validateQuery(listMoneyRequestsQuerySchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user!;
      const query = req.query as Record<string, string | undefined>;

      const result = await listMoneyRequests({
        userId: user.id,
        direction: query['direction'] as 'SENT' | 'RECEIVED' | undefined,
        box: query['box'] as 'incoming' | 'outgoing' | undefined,
        status: query['status'] as MoneyRequestStatus | undefined,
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
 * GET /api/v1/money-requests/:requestId
 * Retrieves a single money request by ID.
 */
moneyRequestsRouter.get(
  '/:requestId',
  validateParams(moneyRequestIdParamSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user!;
      const requestId = String(req.params['requestId']);

      const request = await getMoneyRequestById(requestId, user.id);

      res.json({
        data: request,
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
 * POST /api/v1/money-requests/:requestId/accept
 * Verifies payer PIN and executes the money request payment atomically.
 */
moneyRequestsRouter.post(
  '/:requestId/accept',
  validateParams(moneyRequestIdParamSchema),
  validateBody(acceptMoneyRequestSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user!;
      const requestId = String(req.params['requestId']);
      const { pin } = req.body;

      const idempotencyKey = req.headers['idempotency-key'];
      if (!idempotencyKey || typeof idempotencyKey !== 'string' || idempotencyKey.trim().length === 0) {
        throw Errors.validation('Idempotency-Key header is required to accept a money request.', {
          'headers.idempotency-key': 'Idempotency-Key header is required',
        });
      }

      const result = await acceptMoneyRequest({
        requestId,
        payerUserId: user.id,
        pin,
        idempotencyKey: idempotencyKey.trim(),
        requestIdHeader: req.requestId,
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
 * POST /api/v1/money-requests/:requestId/decline
 * Declines a pending money request (payer only).
 */
moneyRequestsRouter.post(
  '/:requestId/decline',
  validateParams(moneyRequestIdParamSchema),
  validateBody(declineMoneyRequestSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user!;
      const requestId = String(req.params['requestId']);
      const { reason } = req.body;

      const result = await declineMoneyRequest({
        requestId,
        payerUserId: user.id,
        reason: reason ?? undefined,
        requestIdHeader: req.requestId,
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
 * POST /api/v1/money-requests/:requestId/cancel
 * Cancels a pending money request (requester only).
 */
moneyRequestsRouter.post(
  '/:requestId/cancel',
  validateParams(moneyRequestIdParamSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user!;
      const requestId = String(req.params['requestId']);

      const result = await cancelMoneyRequest({
        requestId,
        requesterUserId: user.id,
        requestIdHeader: req.requestId,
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
