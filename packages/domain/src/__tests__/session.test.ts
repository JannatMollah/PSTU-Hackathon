import { describe, expect, it } from 'vitest';
import { prisma } from '@repo/database';
import {
  createSession,
  rotateSession,
  revokeSession,
  verifySessionAndToken,
} from '../auth/session.service.js';

describe('Auth Session Domain Service', () => {
  it('should create a session and verify access token correctly', async () => {
    // 1. Create a test user
    const email = `test_sess_${Date.now()}@example.com`;
    const user = await prisma.user.create({
      data: {
        email,
        normalizedEmail: email,
        name: 'Session Test User',
        status: 'ACTIVE',
        pinVersion: 1,
        pinHash: 'dummy_hash',
        pinAlgorithm: 'argon2id',
        pinSetAt: new Date(),
      },
    });

    // 2. Create session
    const sessionRes = await createSession({
      userId: user.id,
      pinVersion: user.pinVersion,
      sessionType: 'APPLICATION',
    });

    expect(sessionRes.rawRefreshToken).toBeDefined();
    expect(sessionRes.accessToken).toBeDefined();

    // 3. Verify access token
    const verified = await verifySessionAndToken(sessionRes.accessToken);
    expect(verified.user.id).toBe(user.id);
    expect(verified.session.id).toBe(sessionRes.session.id);
    expect(verified.claims.pv).toBe(1);

    // Clean up
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
  });

  it('should rotate session and detect token family reuse', async () => {
    const email = `test_rotate_${Date.now()}@example.com`;
    const user = await prisma.user.create({
      data: {
        email,
        normalizedEmail: email,
        name: 'Rotate Test User',
        status: 'ACTIVE',
        pinVersion: 1,
        pinHash: 'dummy_hash',
        pinAlgorithm: 'argon2id',
        pinSetAt: new Date(),
      },
    });

    // Initial session (Generation 1)
    const gen1 = await createSession({
      userId: user.id,
      pinVersion: user.pinVersion,
      sessionType: 'APPLICATION',
    });

    // Normal rotation -> Generation 2
    const gen2 = await rotateSession(gen1.rawRefreshToken);
    expect(gen2.session.tokenFamilyId).toBe(gen1.session.tokenFamilyId);
    expect(gen2.session.id).not.toBe(gen1.session.id);

    // Normal rotation -> Generation 3
    const gen3 = await rotateSession(gen2.rawRefreshToken);
    expect(gen3.session.tokenFamilyId).toBe(gen1.session.tokenFamilyId);

    // REUSE ATTACK: Present gen1 (already rotated/revoked) token again!
    await expect(rotateSession(gen1.rawRefreshToken)).rejects.toThrow(
      'Session revoked due to token reuse detection.',
    );

    // Entire family should now be revoked (including gen3)
    const gen3Verified = await prisma.authSession.findUnique({
      where: { id: gen3.session.id },
    });
    expect(gen3Verified?.revokedAt).not.toBeNull();

    // Clean up
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
  });

  it('should revoke session on logout', async () => {
    const email = `test_logout_${Date.now()}@example.com`;
    const user = await prisma.user.create({
      data: {
        email,
        normalizedEmail: email,
        name: 'Logout Test User',
        status: 'ACTIVE',
        pinVersion: 1,
        pinHash: 'dummy_hash',
        pinAlgorithm: 'argon2id',
        pinSetAt: new Date(),
      },
    });

    const sessionRes = await createSession({
      userId: user.id,
      pinVersion: user.pinVersion,
      sessionType: 'APPLICATION',
    });

    await revokeSession(sessionRes.session.id, user.id);

    await expect(verifySessionAndToken(sessionRes.accessToken)).rejects.toThrow(
      'Session is invalid or has been revoked.',
    );

    // Clean up
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
  });
});
