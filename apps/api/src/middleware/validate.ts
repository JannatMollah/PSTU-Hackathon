import type { NextFunction, Request, Response } from 'express';
import { type ZodType } from 'zod';
import { Errors, fieldErrorsFromZod } from '@repo/utils';
import type { FieldErrors } from '@repo/types';

/** Zod schemas validated per request section. All sections are optional. */
export interface ValidationSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
  headers?: ZodType;
}

/**
 * Express middleware that validates request data against Zod schemas
 * (Part 1 §1.6: body/query/params/headers).
 *
 * Every provided schema is checked; all field-level errors are collected
 * across sections and returned as a single `400 VALIDATION_ERROR` with
 * `fieldErrors` (PRD §14.1). Validated `body`/`query`/`params` are replaced
 * with the parsed output; `headers` are validated but not replaced (the raw
 * request headers must stay intact for Express internals).
 *
 * @example
 * router.post('/transfers', validate({ body: createTransferSchema }), createTransferHandler);
 */
export function validate(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const fieldErrors: FieldErrors = {};

    const validateTarget = (
      target: 'body' | 'query' | 'params',
      schema: ZodType | undefined,
    ): void => {
      if (!schema) return;
      const result = schema.safeParse(req[target]);
      if (!result.success) {
        Object.assign(fieldErrors, fieldErrorsFromZod(result.error));
        return;
      }
      try {
        req[target] = result.data as never;
      } catch {
        if (typeof req[target] === 'object' && req[target] !== null && typeof result.data === 'object' && result.data !== null) {
          Object.assign(req[target] as Record<string, unknown>, result.data);
        }
      }
    };

    // Headers: validate only (do not replace the raw header object).
    if (schemas.headers) {
      const result = schemas.headers.safeParse(req.headers);
      if (!result.success) {
        Object.assign(fieldErrors, fieldErrorsFromZod(result.error));
      }
    }

    validateTarget('body', schemas.body);
    validateTarget('query', schemas.query);
    validateTarget('params', schemas.params);

    if (Object.keys(fieldErrors).length > 0) {
      next(Errors.validation('Validation failed', fieldErrors));
      return;
    }

    next();
  };
}

export function validateBody(schema: ZodType) {
  return validate({ body: schema });
}

export function validateQuery(schema: ZodType) {
  return validate({ query: schema });
}

export function validateParams(schema: ZodType) {
  return validate({ params: schema });
}

export function validateHeaders(schema: ZodType) {
  return validate({ headers: schema });
}
