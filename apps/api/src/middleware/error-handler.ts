import type { NextFunction, Request, Response } from 'express';
import { Errors, toApiErrorBody, httpStatusForError, isAppError } from '@repo/utils';

/**
 * Handle 404 - Route not found.
 *
 * Responds with the PRD §14.1 error envelope (`NOT_FOUND`).
 */
export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(Errors.notFound(`Route not found: ${req.method} ${req.originalUrl}`));
}

/**
 * Global error handler (PRD §14.1 + Part 1 §1.6.5).
 *
 * - Attaches `requestId` from the request-ID middleware to the error body.
 * - Maps `AppError` / Zod errors to PRD codes with `fieldErrors` via
 *   `toApiErrorBody` (never leaks stack traces or DB details).
 * - Writes a structured log line with `requestId`, actor (if any), operation,
 *   outcome and latency.
 */
export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = req.requestId ?? 'req_unknown';
  const statusCode = httpStatusForError(err);
  const body = toApiErrorBody(err, requestId);

  const startedAt = res.locals['requestStartedAt'] as bigint | undefined;
  const latencyMs =
    startedAt === undefined
      ? undefined
      : Number((process.hrtime.bigint() - startedAt) / 1_000_000n);

  // Log every request failure. The stack is recorded only for programming
  // errors (non-operational) — operational failures are expected and their
  // message/code is enough. Stack traces are never sent to the client.
  const isOperational = !isAppError(err) || err.isOperational;
  console.error(
    JSON.stringify({
      level: 'error',
      msg: 'request_failed',
      requestId,
      actor: null,
      operation: `${req.method} ${req.originalUrl}`,
      outcome: body.error.code,
      statusCode,
      latencyMs,
      ...(isOperational ? {} : { stack: err.stack }),
    }),
  );

  res.status(statusCode).json(body);
}
