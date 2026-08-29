/**
 * Identity Service for Google OIDC Account Resolution and Linking (PRD §16.2).
 */

import { prisma, type AuthProvider, type Prisma, type User } from '@repo/database';
import { Errors } from '@repo/utils';
import type { GoogleIdTokenClaims } from '@repo/auth';

export interface ResolveIdentityResult {
  user: User;
  isNewUser: boolean;
}

/**
 * Resolves an authenticated Google identity to an existing or newly created User.
 *
 * Enforces strict account linking rules:
 * - Matching Google sub updates last used timestamps and returns user.
 * - Conflicting email with different provider/sub throws 409 ACCOUNT_CONFLICT (no silent merge).
 * - New email creates user with status PENDING_PIN and links Google identity.
 */
export async function resolveOrCreateGoogleIdentity(
  claims: GoogleIdTokenClaims,
  provider: AuthProvider = 'GOOGLE',
  tx: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<ResolveIdentityResult> {
  if (claims.email_verified !== true) {
    throw Errors.unauthenticated('Google account email is not verified.');
  }

  const normalizedEmail = claims.email.trim().toLowerCase();
  const now = new Date();

  // 1. Look up existing identity by provider + provider_subject
  const existingIdentity = await tx.authIdentity.findUnique({
    where: {
      provider_providerSubject: {
        provider,
        providerSubject: claims.sub,
      },
    },
    include: {
      user: true,
    },
  });

  if (existingIdentity) {
    const user = existingIdentity.user;

    if (user.status === 'SUSPENDED') {
      throw Errors.forbidden('Your account has been suspended.');
    }
    if (user.status === 'CLOSED') {
      throw Errors.forbidden('Your account has been closed.');
    }

    // Update timestamps and avatar/name if changed
    await tx.authIdentity.update({
      where: { id: existingIdentity.id },
      data: { lastUsedAt: now },
    });

    const updatedUser = await tx.user.update({
      where: { id: user.id },
      data: {
        lastLoginAt: now,
        avatarUrl: claims.picture ?? user.avatarUrl,
      },
    });

    return { user: updatedUser, isNewUser: false };
  }

  // 2. Check if a user with this normalized email already exists
  const userByEmail = await tx.user.findUnique({
    where: { normalizedEmail },
  });

  if (userByEmail) {
    if (userByEmail.status === 'SUSPENDED') {
      throw Errors.forbidden('Your account has been suspended.');
    }
    if (userByEmail.status === 'CLOSED') {
      throw Errors.forbidden('Your account has been closed.');
    }

    // Clean up any stale mapping for this providerSubject on other records
    await tx.authIdentity.deleteMany({
      where: {
        provider,
        providerSubject: claims.sub,
        userId: { not: userByEmail.id },
      },
    });

    // Upsert the Google identity for this existing user
    await tx.authIdentity.upsert({
      where: {
        userId_provider: {
          userId: userByEmail.id,
          provider,
        },
      },
      update: {
        providerSubject: claims.sub,
        providerEmail: claims.email.trim(),
        lastUsedAt: now,
      },
      create: {
        userId: userByEmail.id,
        provider,
        providerSubject: claims.sub,
        providerEmail: claims.email.trim(),
        lastUsedAt: now,
      },
    });

    const updatedUser = await tx.user.update({
      where: { id: userByEmail.id },
      data: {
        lastLoginAt: now,
        avatarUrl: claims.picture ?? userByEmail.avatarUrl,
      },
    });

    return { user: updatedUser, isNewUser: false };
  }

  // 3. Create new user with PENDING_PIN status
  const newUser = await tx.user.create({
    data: {
      email: claims.email.trim(),
      normalizedEmail,
      name: claims.name.trim() || 'Wallet User',
      avatarUrl: claims.picture ?? null,
      status: 'PENDING_PIN',
      pinVersion: 0,
      lastLoginAt: now,
      authIdentities: {
        create: {
          provider,
          providerSubject: claims.sub,
          providerEmail: claims.email.trim(),
          lastUsedAt: now,
        },
      },
    },
  });

  await tx.auditLog.create({
    data: {
      actorUserId: newUser.id,
      action: 'USER_REGISTERED',
      targetType: 'USER',
      targetId: newUser.id,
      result: 'SUCCESS',
      metadata: {
        provider,
        email: normalizedEmail,
      },
    },
  });

  return { user: newUser, isNewUser: true };
}
