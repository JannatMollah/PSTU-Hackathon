/**
 * Custom application error with HTTP status code.
 * Distinguishes operational errors (expected) from programming errors (bugs).
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly isOperational: boolean;
  public readonly code?: string;

  constructor(
    message: string,
    statusCode = 500,
    options?: { isOperational?: boolean; code?: string },
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.isOperational = options?.isOperational ?? true;
    this.code = options?.code;

    // Maintains proper stack trace in V8
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Factory functions for common HTTP errors.
 */
export const Errors = {
  badRequest: (message = 'Bad Request', code?: string) =>
    new AppError(message, 400, { code }),

  unauthorized: (message = 'Unauthorized', code?: string) =>
    new AppError(message, 401, { code }),

  forbidden: (message = 'Forbidden', code?: string) =>
    new AppError(message, 403, { code }),

  notFound: (message = 'Not Found', code?: string) =>
    new AppError(message, 404, { code }),

  conflict: (message = 'Conflict', code?: string) =>
    new AppError(message, 409, { code }),

  internal: (message = 'Internal Server Error') =>
    new AppError(message, 500, { isOperational: false }),
} as const;
