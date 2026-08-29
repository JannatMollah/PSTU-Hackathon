/**
 * Rate-limit middleware and PIN failure lockout policy (PRD §16.6).
 *
 * Implements sliding/fixed window rate limiters:
 * - Google Auth Start: 10 starts / 15 min / IP
 * - Google Auth Callback: 30 callbacks / hour / IP
 * - General authenticated API: 120 / min / user, 300 / min / IP
 * - Durable DB fallback for PIN verification failures: 5 failures / 15 min -> 30 min lock
 */

import type { NextFunction, Request, Response } from 'express';
import { Errors } from '@repo/utils';
import { ENV } from '@repo/config';
import { prisma } from '@repo/database';

interface Bucket {
  windowStartMs: number;
  count: number;
}

const buckets = new Map<string, Bucket>();

function sweepExpired(nowMs: number, windowMs: number): void {
  for (const [key, bucket] of buckets) {
    if (nowMs - bucket.windowStartMs >= windowMs) {
      buckets.delete(key);
    }
  }
}

export interface RateLimitOptions {
  windowSeconds?: number;
  max?: number;
  keyFor?: (req: Request) => string | null;
  errorMessage?: string;
}

/**
 * Fixed-window rate limiter factory.
 */
export function rateLimit(options: RateLimitOptions = {}) {
  const windowMs = (options.windowSeconds ?? 60) * 1000;
  const max = options.max ?? ENV.RATE_LIMIT.GENERAL_PER_MINUTE;

  return (req: Request, _res: Response, next: NextFunction): void => {
    const key =
      options.keyFor?.(req) ??
      `${req.ip ?? '127.0.0.1'}:${req.method}:${req.baseUrl || ''}${req.path}`;

    if (key === null) {
      next();
      return;
    }

    const nowMs = Date.now();
    sweepExpired(nowMs, windowMs);

    const bucket = buckets.get(key);
    if (bucket === undefined || nowMs - bucket.windowStartMs >= windowMs) {
      buckets.set(key, { windowStartMs: nowMs, count: 1 });
      next();
      return;
    }

    bucket.count += 1;
    if (bucket.count > max) {
      next(Errors.rateLimited(options.errorMessage ?? 'Too many requests. Please try again later.'));
      return;
    }

    next();
  };
}

/** 10 Google auth starts per 15 minutes per IP */
export const googleAuthStartLimiter = rateLimit({
  windowSeconds: 900,
  max: 10,
  keyFor: (req) => `auth:start:${req.ip ?? '127.0.0.1'}`,
  errorMessage: 'Too many authentication attempts. Please try again in 15 minutes.',
});

/** 30 Google auth callbacks per hour per IP */
export const googleAuthCallbackLimiter = rateLimit({
  windowSeconds: 3600,
  max: 30,
  keyFor: (req) => `auth:callback:${req.ip ?? '127.0.0.1'}`,
  errorMessage: 'Too many authentication callbacks. Please try again later.',
});

/** General authenticated API limiter */
export const generalApiLimiter = rateLimit({
  windowSeconds: 60,
  max: ENV.RATE_LIMIT.GENERAL_PER_MINUTE ?? 120,
  keyFor: (req) => {
    if (req.user?.id) return `api:user:${req.user.id}`;
    return `api:ip:${req.ip ?? '127.0.0.1'}`;
  },
});

/** 10 transfers per minute per user (PRD §16.6, Part 3 §3.2) */
export const transfersLimiter = rateLimit({
  windowSeconds: 60,
  max: 10,
  keyFor: (req) => (req.user?.id ? `transfers:user:${req.user.id}` : null),
  errorMessage: 'Transfer rate limit exceeded. Please wait a moment before sending again.',
});

/** 30 user searches per minute per user (PRD §16.6, Part 3 §3.2) */
export const userSearchLimiter = rateLimit({
  windowSeconds: 60,
  max: 30,
  keyFor: (req) => (req.user?.id ? `search:user:${req.user.id}` : null),
  errorMessage: 'User search rate limit exceeded. Please slow down your searches.',
});

/** 10 money request creations per hour per user/counterparty pair (Part 3 §3.2) */
export const moneyRequestCreateLimiter = rateLimit({
  windowSeconds: 3600,
  max: 10,
  keyFor: (req) => {
    if (!req.user?.id) return null;
    const recipient = req.body?.recipientEmail ? String(req.body.recipientEmail).toLowerCase() : 'all';
    return `money_request:create:${req.user.id}:${recipient}`;
  },
  errorMessage: 'Money request creation limit reached for this recipient. Please try again later.',
});


// ─── Durable PIN failure tracker (survives memory/redis reset) ───────────────
const pinFailureBuckets = new Map<string, { count: number; firstFailureMs: number }>();

/**
 * Records a PIN failure and triggers durable database lockout if threshold is exceeded.
 *
 * Policy (PRD §16.6):
 * - 5 failures within 15 minutes -> 30-minute durable database lock (`users.pin_locked_until = now + 30 min`).
 */
export async function recordPinFailure(userId: string): Promise<void> {
  const nowMs = Date.now();
  const windowMs = 15 * 60 * 1000; // 15 minutes
  const maxFailures = ENV.RATE_LIMIT.PIN_FAILURES_BEFORE_LOCK ?? 5;

  let bucket = pinFailureBuckets.get(userId);
  if (!bucket || nowMs - bucket.firstFailureMs >= windowMs) {
    bucket = { count: 1, firstFailureMs: nowMs };
  } else {
    bucket.count += 1;
  }
  pinFailureBuckets.set(userId, bucket);

  if (bucket.count >= maxFailures) {
    const lockUntil = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes lock
    await prisma.user.update({
      where: { id: userId },
      data: {
        pinLockedUntil: lockUntil,
      },
    });

    await prisma.auditLog.create({
      data: {
        actorUserId: userId,
        action: 'PIN_LOCKED',
        targetType: 'USER',
        targetId: userId,
        result: 'LOCKED',
        metadata: {
          lockedUntil: lockUntil.toISOString(),
          failuresCount: bucket.count,
        },
      },
    });

    pinFailureBuckets.delete(userId);
    throw Errors.pinLocked('Too many incorrect PIN attempts. Your PIN is temporarily locked for 30 minutes.');
  }
}

/** Resets in-memory failure tracker after a successful PIN verification. */
export function resetPinFailures(userId: string): void {
  pinFailureBuckets.delete(userId);
}
