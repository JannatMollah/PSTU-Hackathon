import type { NextFunction, Request, Response } from 'express';
import { generateRequestId, REQUEST_ID_RE } from '@repo/utils';

declare global {
    // eslint-disable-next-line @typescript-eslint/no-namespace
    namespace Express {
        interface Request {
            /**
             * Correlation id for this request (`req_<random>`).
             * Set by `requestIdMiddleware` and echoed in every response `meta.requestId`
             * (PRD §14.1). Reused by the error handler for the structured log.
             */
            requestId: string;
        }
    }
}

/** HTTP header carrying the request correlation id. */
export const REQUEST_ID_HEADER = 'x-request-id';

/**
 * Request-ID correlation middleware.
 *
 * Generates a `req_<random>` id per request, honors a well-formed inbound
 * `X-Request-Id` when present (distributed tracing), stores it on the request
 * and response locals, and echoes it via the `X-Request-Id` response header.
 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
    const inbound = req.get(REQUEST_ID_HEADER);
    const requestId = inbound !== undefined && REQUEST_ID_RE.test(inbound) ? inbound : generateRequestId();

    req.requestId = requestId;
    res.locals['requestId'] = requestId;
    res.locals['requestStartedAt'] = process.hrtime.bigint();
    res.setHeader(REQUEST_ID_HEADER, requestId);

    next();
}

/** Read the correlation id for a request (defaults to a placeholder). */
export function getRequestId(req: Request): string {
    return req.requestId ?? 'req_unknown';
}
