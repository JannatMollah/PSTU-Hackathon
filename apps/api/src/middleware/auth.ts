/**
 * Authentication and Session Verification Middleware (PRD §16.1, §16.3).
 *
 * Extracts and verifies access tokens from:
 * 1. `Authorization: Bearer <token>` header
 * 2. Signed or unsigned `accessToken` HttpOnly cookie
 *
 * Exposes:
 * - `requireAuth`: Enforces active user with application session.
 * - `requireOnboarding`: Permits restricted onboarding session for PENDING_PIN users.
 * - `optionalAuth`: Populates actor context if valid token is present, continues otherwise.
 */

import type { NextFunction, Request, Response } from 'express';
import { Errors } from '@repo/utils';
import type { AuthSession, User } from '@repo/database';
import { verifySessionAndToken } from '@repo/domain';
import type { AccessTokenClaims } from '@repo/auth';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User;
      session?: AuthSession;
      tokenClaims?: AccessTokenClaims;
    }
  }
}

/** Extract access token string from request header or cookies. */
export function extractAccessToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token.length > 0) return token;
  }

  // Cookie fallback (signed or unsigned)
  if (req.cookies && req.cookies['accessToken']) {
    return req.cookies['accessToken'];
  }
  if (req.signedCookies && req.signedCookies['accessToken']) {
    return req.signedCookies['accessToken'];
  }

  return null;
}

/**
 * Middleware that verifies access token and attaches user & session to `req`.
 */
async function authenticateRequest(req: Request): Promise<void> {
  const token = extractAccessToken(req);
  if (!token) {
    throw Errors.unauthenticated('Authentication is required.');
  }

  const { user, session, claims } = await verifySessionAndToken(token);
  req.user = user;
  req.session = session;
  req.tokenClaims = claims;
}

/**
 * Guard requiring a fully active user with an active application session.
 */
export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await authenticateRequest(req);

    if (!req.user || !req.session) {
      throw Errors.unauthenticated('Authentication is required.');
    }

    if (req.user.status === 'PENDING_PIN') {
      throw Errors.forbidden('PIN setup is required before accessing this resource.');
    }

    if (req.user.status !== 'ACTIVE') {
      throw Errors.forbidden(`Account status '${req.user.status}' is not permitted.`);
    }

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Guard for onboarding endpoints (e.g. PIN setup).
 * Permits users in `PENDING_PIN` status with an `ONBOARDING` or active session.
 */
export async function requireOnboarding(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await authenticateRequest(req);

    if (!req.user || !req.session) {
      throw Errors.unauthenticated('Authentication is required.');
    }

    if (req.user.status === 'SUSPENDED' || req.user.status === 'CLOSED') {
      throw Errors.forbidden(`Account status '${req.user.status}' is not permitted.`);
    }

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Optional authentication middleware for public endpoints that may adapt to authenticated callers.
 */
export async function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const token = extractAccessToken(req);
    if (token) {
      const { user, session, claims } = await verifySessionAndToken(token);
      req.user = user;
      req.session = session;
      req.tokenClaims = claims;
    }
  } catch {
    // Ignore authentication errors on optional routes
  }
  next();
}
