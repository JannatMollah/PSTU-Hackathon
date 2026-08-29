/**
 * Metrics and Observability Service (PRD §17, Part 4 §4.6.7).
 *
 * Tracks request counts, error rates by status code, latency histograms,
 * outbox queue lag, and financial drift alerts.
 */
import type { Request, Response, NextFunction } from 'express';
import { prisma } from '@repo/database';

interface RequestMetric {
  count: number;
  totalDurationMs: number;
}

class MetricsRegistry {
  private requestCounts = new Map<string, number>();
  private statusCounts = new Map<string, number>();
  private routeMetrics = new Map<string, RequestMetric>();
  private startTime = Date.now();

  public recordRequest(method: string, route: string, statusCode: number, durationMs: number): void {
    const methodRoute = `${method} ${route}`;
    const statusKey = `${statusCode}`;

    this.requestCounts.set(methodRoute, (this.requestCounts.get(methodRoute) ?? 0) + 1);
    this.statusCounts.set(statusKey, (this.statusCounts.get(statusKey) ?? 0) + 1);

    const existing = this.routeMetrics.get(methodRoute) ?? { count: 0, totalDurationMs: 0 };
    existing.count += 1;
    existing.totalDurationMs += durationMs;
    this.routeMetrics.set(methodRoute, existing);
  }

  public async getMetricsSummary(): Promise<Record<string, unknown>> {
    const uptimeSeconds = Math.floor((Date.now() - this.startTime) / 1000);

    // Get outbox pending count
    let pendingOutboxEvents = 0;
    try {
      pendingOutboxEvents = await prisma.outboxEvent.count({
        where: { status: 'PENDING' },
      });
    } catch {
      // Ignore in mock/offline mode
    }

    // Check recent reconciliation status
    let lastDriftDetected = false;
    try {
      const lastRun = await prisma.reconciliationRun.findFirst({
        orderBy: { startedAt: 'desc' },
      });
      if (lastRun && lastRun.exceptionCount > 0n) {
        lastDriftDetected = true;
      }
    } catch {
      // Ignore in mock/offline mode
    }

    return {
      uptimeSeconds,
      totalRequests: Array.from(this.statusCounts.values()).reduce((a, b) => a + b, 0),
      statusCodes: Object.fromEntries(this.statusCounts),
      pendingOutboxEvents,
      reconciliationDriftDetected: lastDriftDetected,
      routes: Object.fromEntries(
        Array.from(this.routeMetrics.entries()).map(([k, v]) => [
          k,
          {
            count: v.count,
            avgLatencyMs: v.count > 0 ? Math.round((v.totalDurationMs / v.count) * 100) / 100 : 0,
          },
        ]),
      ),
    };
  }

  public async getPrometheusFormat(): Promise<string> {
    const summary = await this.getMetricsSummary();
    const lines: string[] = [];

    lines.push('# HELP process_uptime_seconds Total application uptime in seconds');
    lines.push('# TYPE process_uptime_seconds gauge');
    lines.push(`process_uptime_seconds ${summary['uptimeSeconds']}`);

    lines.push('# HELP http_requests_total Total number of HTTP requests processed');
    lines.push('# TYPE http_requests_total counter');
    for (const [status, count] of Object.entries(this.statusCounts)) {
      lines.push(`http_requests_total{status="${status}"} ${count}`);
    }

    lines.push('# HELP outbox_events_pending Total number of pending outbox events');
    lines.push('# TYPE outbox_events_pending gauge');
    lines.push(`outbox_events_pending ${summary['pendingOutboxEvents']}`);

    lines.push('# HELP reconciliation_drift_detected Flag indicating whether ledger balance drift is detected (1=yes, 0=no)');
    lines.push('# TYPE reconciliation_drift_detected gauge');
    lines.push(`reconciliation_drift_detected ${summary['reconciliationDriftDetected'] ? 1 : 0}`);

    return lines.join('\n') + '\n';
  }
}

export const metricsRegistry = new MetricsRegistry();

export function metricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const start = process.hrtime.bigint();

  res.on('finish', () => {
    const durationMs = Number((process.hrtime.bigint() - start) / 1_000_000n);
    const route = req.baseUrl || req.path || req.originalUrl;
    metricsRegistry.recordRequest(req.method, route, res.statusCode, durationMs);
  });

  next();
}
