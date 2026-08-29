import { Router, type IRouter } from 'express';
import { healthRouter } from './health.js';

export const apiRouter: IRouter = Router();

// ─── Mount Routes ────────────────────────────────────────
apiRouter.use('/health', healthRouter);

// Add more route modules here as you build features:
// apiRouter.use('/users', usersRouter);
// apiRouter.use('/auth', authRouter);
