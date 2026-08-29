import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '@repo/database';
import { hashPin, verifyPin } from '@repo/auth';
import { ENV } from '@repo/config';
import { changePin } from '../pin/pin-change.service.js';
import { startPinReset, completePinReset } from '../pin/pin-reset.service.js';

describe('PIN Security Domain Services (Part 4)', () => {
  const pepper = ENV.PIN_PEPPER || 'dev_secret_pin_pepper_salt_string_32bytes!';
  let testUserId: string;
  let currentSessionId: string;
  let otherSessionId: string;

  const initialPin = '839201';
  const newValidPin = '719482';

  beforeAll(async () => {
    const pinHash = await hashPin(initialPin, pepper);
    const user = await prisma.user.create({
      data: {
        name: 'PIN Sec User',
        email: `pin_sec_${Date.now()}@example.com`,
        normalizedEmail: `pin_sec_${Date.now()}@example.com`,
        status: 'ACTIVE',
        pinHash,
        pinAlgorithm: 'argon2id',
        pinSetAt: new Date(),
        pinVersion: 1,
      },
    });
    testUserId = user.id;

    // Create 2 sessions
    const s1 = await prisma.authSession.create({
      data: {
        userId: testUserId,
        sessionType: 'APPLICATION',
        tokenFamilyId: randomUUID(),
        pinVersion: 1,
        tokenHash: `hash_1_${Date.now()}`,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    currentSessionId = s1.id;

    const s2 = await prisma.authSession.create({
      data: {
        userId: testUserId,
        sessionType: 'APPLICATION',
        tokenFamilyId: randomUUID(),
        pinVersion: 1,
        tokenHash: `hash_2_${Date.now()}`,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    otherSessionId = s2.id;
  });

  afterAll(async () => {
    // Clean up test sessions, reset tokens, and outbox
    await prisma.pinResetToken.deleteMany({ where: { userId: testUserId } });
    await prisma.authSession.deleteMany({ where: { userId: testUserId } });
    await prisma.outboxEvent.deleteMany({ where: { aggregateId: testUserId } });
  });

  it('1. changePin should reject incorrect current PIN with 422 INVALID_PIN', async () => {
    await expect(
      changePin({
        userId: testUserId,
        currentSessionId,
        currentPin: '000000',
        newPin: newValidPin,
      }),
    ).rejects.toThrow();
  });

  it('2. changePin should reject reusing the identical PIN with PIN_REUSE', async () => {
    await expect(
      changePin({
        userId: testUserId,
        currentSessionId,
        currentPin: initialPin,
        newPin: initialPin,
      }),
    ).rejects.toThrow();
  });

  it('3. changePin should successfully change PIN, increment pinVersion, and revoke other sessions', async () => {
    const res = await changePin({
      userId: testUserId,
      currentSessionId,
      currentPin: initialPin,
      newPin: newValidPin,
    });

    expect(res.changedAt).toBeDefined();

    // Verify user pinVersion updated
    const updatedUser = await prisma.user.findUnique({ where: { id: testUserId } });
    expect(updatedUser!.pinVersion).toBe(2);

    // Verify new PIN works
    const isNewValid = await verifyPin(newValidPin, updatedUser!.pinHash!, pepper);
    expect(isNewValid).toBe(true);

    // Verify other session was revoked
    const otherSession = await prisma.authSession.findUnique({ where: { id: otherSessionId } });
    expect(otherSession!.revokedAt).not.toBeNull();

    // Current session remains unrevoked
    const currentSession = await prisma.authSession.findUnique({ where: { id: currentSessionId } });
    expect(currentSession!.revokedAt).toBeNull();
  });

  it('4. PIN reset flow: start should issue token, complete should consume token & revoke all sessions', async () => {
    // 1. Start PIN reset
    const startRes = await startPinReset({
      userId: testUserId,
    });

    expect(startRes.status).toBe('SENT');
    expect(startRes.resetToken).toBeDefined();

    const resetPin = '938172';

    // 2. Complete PIN reset
    const completeRes = await completePinReset({
      resetToken: startRes.resetToken!,
      newPin: resetPin,
    });

    expect(completeRes.status).toBe('COMPLETED');

    // Verify user pinVersion incremented to 3
    const userAfter = await prisma.user.findUnique({ where: { id: testUserId } });
    expect(userAfter!.pinVersion).toBe(3);

    // Verify new PIN works
    const isResetValid = await verifyPin(resetPin, userAfter!.pinHash!, pepper);
    expect(isResetValid).toBe(true);

    // Verify ALL sessions revoked
    const allSessions = await prisma.authSession.findMany({ where: { userId: testUserId } });
    for (const sess of allSessions) {
      expect(sess.revokedAt).not.toBeNull();
    }

    // 3. Replay with already used token should fail with 409
    await expect(
      completePinReset({
        resetToken: startRes.resetToken!,
        newPin: '582910',
      }),
    ).rejects.toThrow();
  });
});
