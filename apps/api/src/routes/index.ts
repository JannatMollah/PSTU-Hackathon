import { Router, type IRouter } from 'express';
import { healthRouter } from './health.js';
import { authRouter } from './auth.js';
import { meRouter } from './me.js';
import { securityRouter } from './security.js';
import { walletRouter } from './wallet.js';
import { usersRouter } from './users.js';
import { transfersRouter } from './transfers.js';
import { transactionsRouter } from './transactions.js';
import { moneyRequestsRouter } from './money-requests.js';
import { notificationsRouter } from './notifications.js';
import { eventsRouter } from './events.js';
import { opsRouter } from './ops.js';

export const apiRouter: IRouter = Router();

// ─── Mount Routes ────────────────────────────────────────
apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/me', meRouter);
apiRouter.use('/security', securityRouter);
apiRouter.use('/wallet', walletRouter);
apiRouter.use('/users', usersRouter);
apiRouter.use('/transfers', transfersRouter);
apiRouter.use('/transactions', transactionsRouter);
apiRouter.use('/money-requests', moneyRequestsRouter);
apiRouter.use('/notifications', notificationsRouter);
apiRouter.use('/events', eventsRouter);
apiRouter.use('/ops', opsRouter);
