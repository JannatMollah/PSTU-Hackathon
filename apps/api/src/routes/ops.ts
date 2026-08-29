/**
 * Operations, Health, and Metrics Routes (PRD §17, Part 4 §4.4, §4.6.7).
 *
 * Implements:
 * - GET /api/v1/health/live
 * - GET /api/v1/health/ready
 * - GET /api/v1/metrics
 */
import { Router, type IRouter, type Request, type Response, type NextFunction } from 'express';
import { prisma } from '@repo/database';
import { metricsRegistry } from '../metrics.js';
import { sseHub } from '../sse/hub.js';

export const opsRouter: IRouter = Router();

/**
 * GET /api/v1/health/live
 * Liveness probe for load balancer health checking.
 */
opsRouter.get('/health/live', (_req: Request, res: Response): void => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    status: 'UP',
    timestamp: new Date().toISOString(),
  });
});

/**
 * GET /api/v1/health/ready
 * Readiness probe verifying database connectivity, outbox queue lag, and system health.
 */
opsRouter.get('/health/ready', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const checks: Record<string, string | number> = {};

    // 1. Database check
    try {
      await prisma.$queryRaw`SELECT 1`;
      checks['database'] = 'UP';
    } catch {
      checks['database'] = 'DOWN';
    }

    // 2. Outbox pending lag check
    try {
      const pendingCount = await prisma.outboxEvent.count({
        where: { status: 'PENDING' },
      });
      checks['outboxPendingEvents'] = pendingCount;
      checks['outbox'] = pendingCount > 10_000 ? 'DEGRADED' : 'UP';
    } catch {
      checks['outbox'] = 'DOWN';
    }

    // 3. SSE connections
    checks['sseActiveConnections'] = sseHub.getTotalConnectionCount();

    const isHealthy = checks['database'] === 'UP';
    const statusCode = isHealthy ? 200 : 503;

    res.setHeader('Cache-Control', 'no-store');
    res.status(statusCode).json({
      status: isHealthy ? 'UP' : 'DOWN',
      checks,
      meta: {
        requestId: req.requestId,
        timestamp: new Date().toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/metrics
 * Prometheus plain-text or JSON metrics exposition.
 */
opsRouter.get('/metrics', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.setHeader('Cache-Control', 'no-store');

    if (req.headers.accept?.includes('application/json')) {
      const json = await metricsRegistry.getMetricsSummary();
      res.json({
        data: json,
        meta: { requestId: req.requestId },
      });
      return;
    }

    const prometheusText = await metricsRegistry.getPrometheusFormat();
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.send(prometheusText);
  } catch (err) {
    next(err);
  }
});
