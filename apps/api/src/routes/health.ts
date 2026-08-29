import { Router, type IRouter } from 'express';
import type { Request, Response } from 'express';

export const healthRouter: IRouter = Router();

healthRouter.get('/', (_req: Request, res: Response) => {
  res.json({
    success: true,
    data: {
      status: 'healthy',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      environment: process.env['NODE_ENV'] ?? 'development',
    },
    timestamp: new Date().toISOString(),
  });
});
