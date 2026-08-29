/**
 * Transfer Endpoints (PRD §9.2, §14.5, Part 3 §3.4).
 */
import { Router, type IRouter, type Request, type Response, type NextFunction } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { transfersLimiter } from '../middleware/rate-limit.js';
import { validateBody } from '../middleware/validate.js';
import { createTransferSchema } from '@repo/validation';
import { executeTransfer } from '@repo/domain';
import { Errors } from '@repo/utils';

export const transfersRouter: IRouter = Router();

transfersRouter.use(requireAuth);

/**
 * POST /api/v1/transfers
 * Executes an atomic, balanced, idempotent peer-to-peer transfer.
 */
transfersRouter.post(
  '/',
  transfersLimiter,
  validateBody(createTransferSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user!;
      const idempotencyKey = req.headers['idempotency-key'];

      if (!idempotencyKey || typeof idempotencyKey !== 'string' || idempotencyKey.trim().length === 0) {
        throw Errors.validation('Idempotency-Key header is required for transfers.', {
          'headers.idempotency-key': 'Idempotency-Key header is required',
        });
      }

      const { recipientEmail, amount, note } = req.body;

      const result = await executeTransfer({
        senderUserId: user.id,
        recipientEmail,
        amountPoisha: BigInt(amount),
        note: note ?? null,
        idempotencyKey: idempotencyKey.trim(),
        requestId: req.requestId,
      });

      res.status(result.statusCode).json({
        data: result.data,
        meta: {
          requestId: req.requestId,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);
