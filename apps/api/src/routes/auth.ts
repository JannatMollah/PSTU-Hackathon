/**
 * Authentication Route Handlers (PRD §14.2, §16.2, §16.3).
 *
 * Implements:
 * - GET /api/v1/auth/google/start
 * - GET /api/v1/auth/google/callback
 * - POST /api/v1/auth/refresh
 * - POST /api/v1/auth/logout
 */

import { Router, type IRouter, type Request, type Response, type NextFunction } from 'express';
import { ENV } from '@repo/config';
import {
  generateAuthUrl,
  generateNonce,
  generatePkce,
  generateState,
  getOidcProvider,
} from '@repo/auth';
import {
  googleStartQuerySchema,
  googleCallbackQuerySchema,
} from '@repo/validation';
import {
  consumeFlowContext,
  createFlowContext,
  createSession,
  resolveOrCreateGoogleIdentity,
  revokeSession,
  rotateSession,
} from '@repo/domain';
import { Errors } from '@repo/utils';
import { validateQuery } from '../middleware/validate.js';
import {
  googleAuthStartLimiter,
  googleAuthCallbackLimiter,
} from '../middleware/rate-limit.js';

export const authRouter: IRouter = Router();

/** Cookie options helper */
function cookieOptions(maxAgeMs: number) {
  return {
    httpOnly: true,
    secure: ENV.IS_PRODUCTION,
    sameSite: 'lax' as const,
    maxAge: maxAgeMs,
    path: '/',
  };
}

/**
 * GET /api/v1/auth/google/start
 *
 * Generates PKCE, state, and nonce, stores encrypted flow context, and redirects to Google.
 */
authRouter.get(
  '/google/start',
  googleAuthStartLimiter,
  validateQuery(googleStartQuerySchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const returnTo = req.query.returnTo as string | undefined;

      const state = generateState();
      const nonce = generateNonce();
      const { codeVerifier, codeChallenge } = generatePkce();

      await createFlowContext({
        purpose: 'LOGIN',
        state,
        nonce,
        pkceVerifier: codeVerifier,
        returnPath: returnTo ?? null,
      });

      const clientId = ENV.GOOGLE.CLIENT_ID || 'mock-google-client-id';
      const redirectUri = ENV.GOOGLE.REDIRECT_URI;

      const authUrl = generateAuthUrl({
        clientId,
        redirectUri,
        state,
        nonce,
        codeChallenge,
      });

      // If client requests JSON representation (API clients/tests)
      if (req.headers.accept?.includes('application/json')) {
        res.json({
          data: {
            authUrl,
            state,
          },
          meta: { requestId: req.requestId },
        });
        return;
      }

      res.redirect(authUrl);
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /api/v1/auth/google/callback
 *
 * Handles Google OAuth callback: consumes flow context, verifies ID token,
 * establishes session, sets secure cookies, and redirects.
 */
authRouter.get(
  '/google/callback',
  googleAuthCallbackLimiter,
  validateQuery(googleCallbackQuerySchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const query = req.query as { code?: string; state: string; error?: string };

      if (query.error) {
        throw Errors.badRequest(`Google OAuth authorization failed: ${query.error}`);
      }

      if (!query.code) {
        throw Errors.badRequest('Authorization code is missing from callback.');
      }

      // 1. Consume flow context (guarantees consume-once / single use)
      const flowContext = await consumeFlowContext(query.state);

      const clientId = ENV.GOOGLE.CLIENT_ID || 'mock-google-client-id';
      const clientSecret = ENV.GOOGLE.CLIENT_SECRET || 'mock-google-client-secret';
      const redirectUri = ENV.GOOGLE.REDIRECT_URI;

      // 2. Exchange authorization code for tokens
      const tokenResponse = await getOidcProvider().exchangeCode({
        code: query.code,
        codeVerifier: flowContext.pkceVerifier,
        clientId,
        clientSecret,
        redirectUri,
      });

      // 3. Verify ID Token & extract claims
      const claims = await getOidcProvider().verifyIdToken({
        idToken: tokenResponse.id_token,
        clientId,
      });

      // 4. Resolve or create user & link Google identity
      const { user, isNewUser } = await resolveOrCreateGoogleIdentity(claims);

      // 5. Establish session (ONBOARDING for PENDING_PIN, APPLICATION for ACTIVE)
      const sessionType = user.status === 'ACTIVE' ? 'APPLICATION' : 'ONBOARDING';

      const sessionResult = await createSession({
        userId: user.id,
        pinVersion: user.pinVersion,
        sessionType,
        deviceName: req.headers['user-agent'],
        ipHash: req.ip,
      });

      // 6. Set HttpOnly session cookies
      const accessTokenMaxAge = (ENV.AUTH_SECRETS.ACCESS_TOKEN_TTL_SECONDS ?? 900) * 1000;
      const refreshTokenMaxAge = (ENV.AUTH_SECRETS.REFRESH_TOKEN_TTL_SECONDS ?? 2_592_000) * 1000;

      res.cookie('accessToken', sessionResult.accessToken, cookieOptions(accessTokenMaxAge));
      res.cookie('refreshToken', sessionResult.rawRefreshToken, cookieOptions(refreshTokenMaxAge));

      // 7. Redirect or return JSON
      const targetPath =
        user.status === 'PENDING_PIN'
          ? '/onboarding/pin'
          : flowContext.returnPath || '/dashboard';

      if (req.headers.accept?.includes('application/json')) {
        res.json({
          data: {
            user: {
              id: user.id,
              name: user.name,
              email: user.email,
              avatarUrl: user.avatarUrl,
              status: user.status,
              pinConfigured: user.status === 'ACTIVE',
              createdAt: user.createdAt.toISOString(),
            },
            isNewUser,
            sessionType,
            accessToken: sessionResult.accessToken,
            redirectTo: targetPath,
          },
          meta: { requestId: req.requestId },
        });
        return;
      }

      res.redirect(`${ENV.WEB_APP_BASE_URL}${targetPath}`);
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/v1/auth/refresh
 *
 * Rotates the refresh token and issues a fresh access token.
 */
authRouter.post('/refresh', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rawRefreshToken =
      req.cookies?.['refreshToken'] ??
      req.signedCookies?.['refreshToken'] ??
      (req.body?.refreshToken as string | undefined);

    if (!rawRefreshToken) {
      throw Errors.unauthenticated('Refresh token is missing.');
    }

    const result = await rotateSession(rawRefreshToken, {
      requestId: req.requestId,
      ipHash: req.ip,
      userAgentHash: req.headers['user-agent'],
    });

    const accessTokenMaxAge = (ENV.AUTH_SECRETS.ACCESS_TOKEN_TTL_SECONDS ?? 900) * 1000;
    const refreshTokenMaxAge = (ENV.AUTH_SECRETS.REFRESH_TOKEN_TTL_SECONDS ?? 2_592_000) * 1000;

    res.cookie('accessToken', result.accessToken, cookieOptions(accessTokenMaxAge));
    res.cookie('refreshToken', result.rawRefreshToken, cookieOptions(refreshTokenMaxAge));

    res.json({
      data: {
        accessToken: result.accessToken,
        sessionType: result.session.sessionType,
      },
      meta: { requestId: req.requestId },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/auth/logout
 *
 * Revokes the active session and clears cookies (idempotent).
 */
authRouter.post('/logout', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const _rawRefreshToken =
      req.cookies?.['refreshToken'] ??
      req.signedCookies?.['refreshToken'] ??
      (req.body?.refreshToken as string | undefined);

    if (req.session?.id) {
      await revokeSession(req.session.id, req.user?.id, {
        requestId: req.requestId,
        ipHash: req.ip,
        userAgentHash: req.headers['user-agent'],
      });
    }

    res.clearCookie('accessToken', { path: '/' });
    res.clearCookie('refreshToken', { path: '/' });

    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/auth/dev-login
 *
 * Development and local demo helper that resolves or creates the real user identity
 * and establishes valid application/onboarding sessions in the PostgreSQL database.
 */
authRouter.post('/dev-login', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (ENV.IS_PRODUCTION) {
      throw Errors.forbidden('Dev login is only available in development mode.');
    }

    const { email, name, avatarUrl } = req.body as {
      email?: string;
      name?: string;
      avatarUrl?: string;
    };

    if (!email || typeof email !== 'string' || !email.includes('@')) {
      throw Errors.badRequest('A valid email address is required.');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const displayName = name?.trim() || normalizedEmail.split('@')[0];
    const sub = `google_dev_${Buffer.from(normalizedEmail).toString('hex').slice(0, 24)}`;

    const { user, isNewUser } = await resolveOrCreateGoogleIdentity({
      sub,
      email: normalizedEmail,
      email_verified: true,
      name: displayName || 'User',
      picture: avatarUrl || undefined,
      iss: 'https://accounts.google.com',
      aud: ENV.GOOGLE.CLIENT_ID || 'mock-google-client-id',
      exp: Math.floor(Date.now() / 1000) + 3600,
      iat: Math.floor(Date.now() / 1000),
    });

    const sessionType = user.status === 'ACTIVE' ? 'APPLICATION' : 'ONBOARDING';

    const sessionResult = await createSession({
      userId: user.id,
      pinVersion: user.pinVersion,
      sessionType,
      deviceName: req.headers['user-agent'],
      ipHash: req.ip,
    });

    const accessTokenMaxAge = (ENV.AUTH_SECRETS.ACCESS_TOKEN_TTL_SECONDS ?? 900) * 1000;
    const refreshTokenMaxAge = (ENV.AUTH_SECRETS.REFRESH_TOKEN_TTL_SECONDS ?? 2_592_000) * 1000;

    res.cookie('accessToken', sessionResult.accessToken, cookieOptions(accessTokenMaxAge));
    res.cookie('refreshToken', sessionResult.rawRefreshToken, cookieOptions(refreshTokenMaxAge));

    const targetPath = user.status === 'PENDING_PIN' ? '/onboarding/pin' : '/dashboard';

    res.json({
      data: {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          avatarUrl: user.avatarUrl,
          status: user.status,
          pinConfigured: user.status === 'ACTIVE',
          createdAt: user.createdAt.toISOString(),
        },
        isNewUser,
        sessionType,
        accessToken: sessionResult.accessToken,
        redirectTo: targetPath,
      },
      meta: { requestId: req.requestId },
    });
  } catch (err) {
    next(err);
  }
});
