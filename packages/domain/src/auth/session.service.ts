/**
 * Session Service for Application & Onboarding Session Lifecycle (PRD §16.3).
 *
 * Implements:
 * - Refresh token generation, hashing, and rotation.
 * - Token family tracking and automated reuse revocation.
 * - Access token issuing and verification with PIN version snapshot check.
 * - Session revocation on logout and security events.
 */

import { randomUUID } from 'node:crypto';
import { prisma, type AuthSession, type Prisma, type User } from '@repo/database';
import { ENV } from '@repo/config';
import {
  createAccessToken,
  generateRefreshToken,
  hashToken,
  verifyAccessToken,
  type AccessTokenClaims,
  type SessionType,
} from '@repo/auth';
import { Errors } from '@repo/utils';

export interface CreateSessionParams {
  userId: string;
  pinVersion: number;
  sessionType: SessionType;
  deviceName?: string | null;
  userAgentHash?: string | null;
  ipHash?: string | null;
  tokenFamilyId?: string;
  ttlSeconds?: number;
}

export interface SessionResult {
  session: AuthSession;
  rawRefreshToken: string;
  accessToken: string;
}

export interface RequestInfo {
  deviceName?: string | null;
  userAgentHash?: string | null;
  ipHash?: string | null;
  requestId?: string | null;
}

/**
 * Creates a new auth session and returns the raw refresh token and access token.
 */
export async function createSession(
  params: CreateSessionParams,
  tx: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<SessionResult> {
  const rawRefreshToken = generateRefreshToken();
  const tokenHash = hashToken(rawRefreshToken);
  const tokenFamilyId = params.tokenFamilyId ?? randomUUID();

  const ttl = params.ttlSeconds ?? ENV.AUTH_SECRETS.REFRESH_TOKEN_TTL_SECONDS ?? 2_592_000;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttl * 1000);

  const session = await tx.authSession.create({
    data: {
      userId: params.userId,
      tokenHash,
      tokenFamilyId,
      sessionType: params.sessionType,
      pinVersion: params.pinVersion,
      deviceName: params.deviceName,
      userAgentHash: params.userAgentHash,
      ipHash: params.ipHash,
      expiresAt,
      lastUsedAt: now,
    },
  });

  const accessTokenSecret =
    ENV.AUTH_SECRETS.ACCESS_TOKEN_SECRET || 'dev_secret_access_token_signing_key_32bytes!';

  const accessToken = await createAccessToken({
    userId: params.userId,
    sessionId: session.id,
    pinVersion: params.pinVersion,
    sessionType: params.sessionType,
    secret: accessTokenSecret,
    expiresInSeconds: ENV.AUTH_SECRETS.ACCESS_TOKEN_TTL_SECONDS ?? 900,
  });

  return {
    session,
    rawRefreshToken,
    accessToken,
  };
}

/**
 * Rotates a refresh token: revokes the presented session and issues a new one in the same family.
 *
 * If a revoked session is presented again, revokes the ENTIRE token family (reuse detection).
 */
export async function rotateSession(
  rawRefreshToken: string,
  reqInfo?: RequestInfo,
  tx: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<SessionResult & { user: User }> {
  if (!rawRefreshToken || typeof rawRefreshToken !== 'string') {
    throw Errors.unauthenticated('Refresh token is required.');
  }

  const tokenHash = hashToken(rawRefreshToken);
  const now = new Date();

  const session = await tx.authSession.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!session) {
    throw Errors.unauthenticated('Invalid or expired refresh token.');
  }

  // ─── Token Family Reuse Detection ─────────────────────────────────────
  if (session.revokedAt !== null) {
    // Revoked token reused -> security violation! Revoke entire family.
    await tx.authSession.updateMany({
      where: {
        tokenFamilyId: session.tokenFamilyId,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
      },
    });

    await tx.auditLog.create({
      data: {
        actorUserId: session.userId,
        action: 'SESSION_REUSE_DETECTED',
        targetType: 'AUTH_SESSION',
        targetId: session.id,
        result: 'FAMILY_REVOKED',
        requestId: reqInfo?.requestId,
        ipHash: reqInfo?.ipHash,
        userAgentHash: reqInfo?.userAgentHash,
        metadata: {
          tokenFamilyId: session.tokenFamilyId,
        },
      },
    });

    throw Errors.unauthenticated('Session revoked due to token reuse detection.');
  }

  // Check expiration
  if (session.expiresAt.getTime() <= now.getTime()) {
    throw Errors.unauthenticated('Refresh token has expired.');
  }

  // Check user status
  if (session.user.status === 'SUSPENDED') {
    throw Errors.forbidden('Your account is suspended.');
  }
  if (session.user.status === 'CLOSED') {
    throw Errors.forbidden('Your account is closed.');
  }

  // Revoke current session
  await tx.authSession.update({
    where: { id: session.id },
    data: {
      revokedAt: now,
      lastUsedAt: now,
    },
  });

  // Determine session type (active users get APPLICATION, pending get ONBOARDING)
  const sessionType: SessionType =
    session.user.status === 'ACTIVE' ? 'APPLICATION' : 'ONBOARDING';

  // Issue new session in the same token family with current user PIN version
  const newSessionResult = await createSession(
    {
      userId: session.userId,
      pinVersion: session.user.pinVersion,
      sessionType,
      tokenFamilyId: session.tokenFamilyId,
      deviceName: reqInfo?.deviceName ?? session.deviceName,
      userAgentHash: reqInfo?.userAgentHash ?? session.userAgentHash,
      ipHash: reqInfo?.ipHash ?? session.ipHash,
    },
    tx,
  );

  return {
    ...newSessionResult,
    user: session.user,
  };
}

/**
 * Revokes a specific session (e.g. during logout).
 */
export async function revokeSession(
  sessionId: string,
  userId?: string,
  reqInfo?: RequestInfo,
  tx: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<void> {
  const now = new Date();

  await tx.authSession.updateMany({
    where: {
      id: sessionId,
      revokedAt: null,
    },
    data: {
      revokedAt: now,
    },
  });

  if (userId) {
    await tx.auditLog.create({
      data: {
        actorUserId: userId,
        action: 'LOGOUT',
        targetType: 'AUTH_SESSION',
        targetId: sessionId,
        result: 'SUCCESS',
        requestId: reqInfo?.requestId,
        ipHash: reqInfo?.ipHash,
        userAgentHash: reqInfo?.userAgentHash,
      },
    });
  }
}

export interface VerifiedSessionContext {
  user: User;
  session: AuthSession;
  claims: AccessTokenClaims;
}

/**
 * Verifies an access token and resolves its database session and user.
 */
export async function verifySessionAndToken(
  accessToken: string,
  tx: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<VerifiedSessionContext> {
  const accessTokenSecret =
    ENV.AUTH_SECRETS.ACCESS_TOKEN_SECRET || 'dev_secret_access_token_signing_key_32bytes!';

  const claims = await verifyAccessToken(accessToken, accessTokenSecret);

  const session = await tx.authSession.findUnique({
    where: { id: claims.sid },
    include: { user: true },
  });

  if (!session || session.revokedAt !== null || session.expiresAt.getTime() <= Date.now()) {
    throw Errors.unauthenticated('Session is invalid or has been revoked.');
  }

  const user = session.user;
  if (user.status === 'SUSPENDED') {
    throw Errors.forbidden('Your account is suspended.');
  }
  if (user.status === 'CLOSED') {
    throw Errors.forbidden('Your account is closed.');
  }

  // Enforce pin_version snapshot parity (allow freshly completed onboarding session replay)
  const isFreshlyCompletedOnboarding =
    claims.st === 'ONBOARDING' && claims.pv === 0 && user.pinVersion === 1;

  if (user.pinVersion !== claims.pv && !isFreshlyCompletedOnboarding) {
    throw Errors.unauthenticated('Security credentials changed. Please log in again.');
  }

  return {
    user,
    session,
    claims,
  };
}
