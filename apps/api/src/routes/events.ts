/**
 * Server-Sent Events (SSE) Route (PRD §13.3, §14.6, Part 4 §4.4).
 *
 * GET /api/v1/events
 * Streams real-time notifications and balance updates to connected clients.
 */
import { Router, type IRouter, type Request, type Response, type NextFunction } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { sseHub } from '../sse/hub.js';

export const eventsRouter: IRouter = Router();

eventsRouter.get(
  '/',
  requireAuth,
  (req: Request, res: Response, _next: NextFunction): void => {
    const user = req.user!;
    const lastEventId = req.headers['last-event-id'] as string | undefined;

    // Set standard SSE response headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    // Register with SSE hub
    sseHub.addClient(user.id, res, lastEventId);
  },
);
