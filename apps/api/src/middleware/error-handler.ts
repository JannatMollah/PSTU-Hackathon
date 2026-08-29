import type { Request, Response, NextFunction } from 'express';
import { AppError } from '@repo/utils';

/**
 * Handle 404 - Route not found.
 */
export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404));
}

/**
 * Global error handler.
 * Converts errors into a standardized API error response.
 *
 * NOTE: The PRD §14.1 envelope ({ error: { code, message, fieldErrors }, meta: { requestId } })
 * replaces this response shape in PART 1. This is the temporary scaffold-compatible version.
 */
export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const statusCode = err instanceof AppError ? err.statusCode : 500;
  const isOperational = err instanceof AppError ? err.isOperational : false;

  // Log unexpected errors
  if (!isOperational) {
    console.error('💥 Unexpected error:', err);
  }

  const response: Record<string, unknown> = {
    success: false,
    error: {
      message: isOperational ? err.message : 'Internal Server Error',
      statusCode,
      code: err instanceof AppError ? err.code : undefined,
    },
    timestamp: new Date().toISOString(),
  };

  res.status(statusCode).json(response);
}
