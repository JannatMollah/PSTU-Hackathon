/**
 * Security, PIN Setup, PIN Change, and PIN Reset Route Handlers (PRD §6.2, §14.3, §16.4, Part 4 §4.4).
 *
 * Implements:
 * - POST /api/v1/security/pin/setup
 * - POST /api/v1/security/pin/change
 * - POST /api/v1/security/pin/reset/start
 * - POST /api/v1/security/pin/reset/complete
 */

import { Router, type IRouter, type Request, type Response, type NextFunction } from 'express';
import {
  pinSetupSchema,
  pinChangeSchema,
  pinResetStartSchema,
  pinResetCompleteSchema,
  idempotencyKeySchema,
} from '@repo/validation';
import {
  setupPinAndFundWallet,
  changePin,
  startPinReset,
  completePinReset,
} from '@repo/domain';
import { Errors } from '@repo/utils';
import { requireAuth, requireOnboarding } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { generalApiLimiter } from '../middleware/rate-limit.js';

export const securityRouter: IRouter = Router();

/**
 * POST /api/v1/security/pin/setup
 * Sets up user's 6-digit transaction PIN, creates wallet, and posts initial demo funding.
 */
securityRouter.post(
  '/pin/setup',
  generalApiLimiter,
  requireOnboarding,
  validateBody(pinSetupSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = req.user;
      const session = req.session;

      if (!user || !session) {
        throw Errors.unauthenticated('Authentication is required.');
      }

      // Validate Idempotency-Key header
      const rawIdempotencyKey = req.headers['idempotency-key'];
      if (!rawIdempotencyKey || typeof rawIdempotencyKey !== 'string') {
        throw Errors.validation('Idempotency-Key header is required for PIN setup.', {
          'Idempotency-Key': 'Header is required',
        });
      }

      const keyValidation = idempotencyKeySchema.safeParse(rawIdempotencyKey);
      if (!keyValidation.success) {
        throw Errors.validation('Invalid Idempotency-Key format.', {
          'Idempotency-Key': 'Must be a valid UUID format',
        });
      }

      const { pin, confirmPin } = req.body as { pin: string; confirmPin: string };

      const result = await setupPinAndFundWallet({
        userId: user.id,
        sessionId: session.id,
        pin,
        confirmPin,
        idempotencyKey: keyValidation.data,
        reqInfo: {
          requestId: req.requestId,
          ipHash: req.ip,
          userAgentHash: req.headers['user-agent'],
        },
      });

      res.status(201).json({
        data: result,
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/v1/security/pin/change
 * Authenticated PIN change. Verifies current PIN, hashes new PIN, increments pinVersion,
 * and revokes all other active sessions except current.
 */
securityRouter.post(
  '/pin/change',
  generalApiLimiter,
  requireAuth,
  validateBody(pinChangeSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = req.user!;
      const session = req.session;
      const { currentPin, newPin } = req.body;

      const result = await changePin({
        userId: user.id,
        currentSessionId: session?.id,
        currentPin,
        newPin,
        requestId: req.requestId,
        ipHash: req.ip,
        userAgentHash: req.headers['user-agent'],
      });

      res.json({
        data: result,
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/v1/security/pin/reset/start
 * Initiates PIN reset flow. Dispatches a 10-minute reset token to user's email.
 */
securityRouter.post(
  '/pin/reset/start',
  generalApiLimiter,
  validateBody(pinResetStartSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email } = req.body;

      const result = await startPinReset({
        userId: req.user?.id,
        email,
        requestId: req.requestId,
        ipHash: req.ip,
        userAgentHash: req.headers['user-agent'],
      });

      res.json({
        data: { status: result.status, resetToken: result.resetToken },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/v1/security/pin/reset/complete
 * Completes PIN reset using single-use reset token and revokes ALL active sessions.
 */
securityRouter.post(
  '/pin/reset/complete',
  generalApiLimiter,
  validateBody(pinResetCompleteSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { resetToken, newPin } = req.body;

      const result = await completePinReset({
        resetToken,
        newPin,
        requestId: req.requestId,
        ipHash: req.ip,
        userAgentHash: req.headers['user-agent'],
      });

      res.json({
        data: result,
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  },
);
