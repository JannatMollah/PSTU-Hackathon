/**
 * Transaction History Endpoints (PRD §14.5, Part 3 §3.4).
 */
import { Router, type IRouter, type Request, type Response, type NextFunction } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { validateQuery, validateParams } from '../middleware/validate.js';
import { listTransactionsQuerySchema, transactionIdParamSchema } from '@repo/validation';
import { listTransactions, getTransactionById } from '@repo/domain';

export const transactionsRouter: IRouter = Router();

transactionsRouter.use(requireAuth);

/**
 * GET /api/v1/transactions
 * Returns cursor-paginated transaction history with filters and search.
 */
transactionsRouter.get(
  '/',
  validateQuery(listTransactionsQuerySchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user!;
      const query = req.query as Record<string, string | undefined>;

      const result = await listTransactions({
        userId: user.id,
        cursor: query['cursor'],
        limit: query['limit'] ? parseInt(query['limit'], 10) : undefined,
        direction: query['direction'] as 'INCOMING' | 'OUTGOING' | 'SENT' | 'RECEIVED' | undefined,
        type: query['type'],
        from: query['from'],
        to: query['to'],
        search: query['search'],
        minAmountPoisha: query['minAmountPoisha'],
        maxAmountPoisha: query['maxAmountPoisha'],
        sort: query['sort'] as 'newest' | 'oldest' | undefined,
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
 * GET /api/v1/transactions/:transactionId
 * Returns transaction detail and its balanced double-entry ledger lines.
 */
transactionsRouter.get(
  '/:transactionId',
  validateParams(transactionIdParamSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user!;
      const transactionId = String(req.params['transactionId']);

      const detail = await getTransactionById(transactionId, user.id);

      res.json({
        data: detail,
        meta: {
          requestId: req.requestId,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);
