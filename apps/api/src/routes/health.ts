import { Router, type IRouter } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { prisma } from '@repo/database';
import { Errors } from '@repo/utils';
import type { ApiSuccess, LiveHealthData, ReadyHealthData } from '@repo/types';

export const healthRouter: IRouter = Router();

/**
 * GET /health/live — liveness probe.
 *
 * Public, minimal: the process is up, so respond `ok`. No dependencies are
 * touched (a dead dependency must not kill the liveness probe).
 */
healthRouter.get('/live', (_req: Request, res: Response) => {
  const body: ApiSuccess<LiveHealthData> = {
    data: {
      status: 'ok',
      uptime: process.uptime(),
    },
    meta: { requestId: res.locals['requestId'] as string },
  };
  res.json(body);
});

/**
 * GET /health/ready — readiness probe (Part 1 §1.6.6).
 *
 * Executes `SELECT 1` via `prisma.$queryRaw`. On failure the probe responds
 * `503 SERVICE_UNAVAILABLE` (PRD §14.1 envelope). Redis is optional in Part 1
 * and reported as `degraded` (Part 4 wires the real check).
 */
healthRouter.get(
  '/ready',
  async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    let database: 'ok' | 'unavailable' = 'ok';
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      database = 'unavailable';
    }

    if (database === 'unavailable') {
      next(Errors.serviceUnavailable('Service temporarily unavailable.'));
      return;
    }

    const body: ApiSuccess<ReadyHealthData> = {
      data: {
        status: 'ready',
        checks: {
          database,
          redis: 'degraded',
        },
      },
      meta: { requestId: res.locals['requestId'] as string },
    };
    res.json(body);
  },
);
