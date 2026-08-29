/**
 * Wallet Endpoints (PRD §14.4, Part 3 §3.4).
 */
import { Router, type IRouter, type Request, type Response, type NextFunction } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { getWalletByUserId } from '@repo/domain';
import { poishaToBdt } from '@repo/utils';

export const walletRouter: IRouter = Router();

walletRouter.use(requireAuth);

/**
 * GET /api/v1/wallet/balance
 * Returns strongly consistent materialized wallet balance.
 */
walletRouter.get(
  '/balance',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user!;
      const wallet = await getWalletByUserId(user.id);

      const balancePoishaStr = wallet.availableBalancePoisha.toString();
      const balanceDisplay = poishaToBdt(wallet.availableBalancePoisha);


      res.setHeader('Cache-Control', 'no-store');
      res.json({
        data: {
          walletId: wallet.id,
          availableBalancePoisha: balancePoishaStr,
          availableBalanceDisplay: balanceDisplay,
          currency: wallet.currency,
          ledgerAccountId: wallet.ledgerAccountId,
          version: wallet.version.toString(),
          updatedAt: wallet.updatedAt.toISOString(),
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
