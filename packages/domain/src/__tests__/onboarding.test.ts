import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '@repo/database';
import { createSession } from '../auth/session.service.js';
import { setupPinAndFundWallet } from '../onboarding/onboarding.service.js';
import { verifyPin } from '@repo/auth';
import { ENV } from '@repo/config';

describe('Onboarding & PIN Setup Domain Service', () => {
  it('should atomically complete PIN setup, create wallet, post balanced initial funding, and handle idempotency replay', async () => {
    const timestamp = Date.now();
    const email = `onboard_test_${timestamp}@example.com`;

    // 1. Create a new user in PENDING_PIN status
    const user = await prisma.user.create({
      data: {
        email,
        normalizedEmail: email,
        name: 'Onboard Test User',
        status: 'PENDING_PIN',
        pinVersion: 0,
      },
    });

    // 2. Create restricted onboarding session
    const sessionRes = await createSession({
      userId: user.id,
      pinVersion: 0,
      sessionType: 'ONBOARDING',
    });

    const idempotencyKey = randomUUID();
    const pin = '839201';

    // 3. Complete PIN setup & initial funding
    const result = await setupPinAndFundWallet({
      userId: user.id,
      sessionId: sessionRes.session.id,
      pin,
      confirmPin: pin,
      idempotencyKey,
    });

    expect(result.initialFundingReference).toMatch(/^TXN-[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(result.balancePoisha).toBe('10000000');
    expect(result.currency).toBe('BDT');

    // 4. Verify User state in DB
    const updatedUser = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(updatedUser.status).toBe('ACTIVE');
    expect(updatedUser.pinVersion).toBe(1);
    expect(updatedUser.pinHash).not.toBeNull();
    expect(updatedUser.pinAlgorithm).toBe('argon2id');
    expect(updatedUser.pinSetAt).not.toBeNull();

    // Verify stored PIN hash
    const pepper = ENV.PIN_PEPPER || 'dev_secret_pin_pepper_salt_string_32bytes!';
    const pinValid = await verifyPin(pin, updatedUser.pinHash!, pepper);
    expect(pinValid).toBe(true);

    // 5. Verify Wallet & Ledger Account in DB
    const wallets = await prisma.wallet.findMany({
      where: { userId: user.id },
      include: { ledgerAccount: true },
    });
    expect(wallets).toHaveLength(1);
    expect(wallets[0]?.availableBalancePoisha).toBe(10_000_000n);
    expect(wallets[0]?.status).toBe('ACTIVE');
    expect(wallets[0]?.ledgerAccount.type).toBe('WALLET_LIABILITY');

    // 6. Verify Financial Transaction and Balanced Ledger Entries
    const transactions = await prisma.financialTransaction.findMany({
      where: { beneficiaryUserId: user.id },
      include: { ledgerEntries: true },
    });
    expect(transactions).toHaveLength(1);
    expect(transactions[0]?.type).toBe('INITIAL_FUNDING');
    expect(transactions[0]?.amountPoisha).toBe(10_000_000n);
    expect(transactions[0]?.ledgerEntries).toHaveLength(2);

    const debitEntry = transactions[0]?.ledgerEntries.find((e) => e.side === 'DEBIT');
    const creditEntry = transactions[0]?.ledgerEntries.find((e) => e.side === 'CREDIT');
    expect(debitEntry?.amountPoisha).toBe(10_000_000n);
    expect(creditEntry?.amountPoisha).toBe(10_000_000n);

    // 7. Verify Audit Log and Outbox Event
    const auditLogs = await prisma.auditLog.findMany({
      where: { actorUserId: user.id, action: 'PIN_SETUP' },
    });
    expect(auditLogs.length).toBeGreaterThanOrEqual(1);

    const outboxEvents = await prisma.outboxEvent.findMany({
      where: { aggregateId: user.id, eventType: 'INITIAL_FUNDING' },
    });
    expect(outboxEvents.length).toBeGreaterThanOrEqual(1);

    // 8. Replay with the SAME idempotency key (must return existing result without duplicate funding)
    const replayResult = await setupPinAndFundWallet({
      userId: user.id,
      sessionId: sessionRes.session.id,
      pin,
      confirmPin: pin,
      idempotencyKey,
    });

    expect(replayResult.initialFundingReference).toBe(result.initialFundingReference);
    expect(replayResult.balancePoisha).toBe('10000000');

    // Confirm no duplicate wallets or transactions were created
    const walletsAfter = await prisma.wallet.findMany({ where: { userId: user.id } });
    expect(walletsAfter).toHaveLength(1);

    const txnsAfter = await prisma.financialTransaction.findMany({ where: { beneficiaryUserId: user.id } });
    expect(txnsAfter).toHaveLength(1);

    // Clean up
    await prisma.authSession.deleteMany({ where: { userId: user.id } }).catch(() => {});
  });

  it('should reject invalid PIN policy during onboarding', async () => {
    const timestamp = Date.now();
    const user = await prisma.user.create({
      data: {
        email: `policy_test_${timestamp}@example.com`,
        normalizedEmail: `policy_test_${timestamp}@example.com`,
        name: 'Policy Test User',
        status: 'PENDING_PIN',
        pinVersion: 0,
      },
    });

    const sessionRes = await createSession({
      userId: user.id,
      pinVersion: 0,
      sessionType: 'ONBOARDING',
    });

    // 123456 is a trivial sequential PIN
    await expect(
      setupPinAndFundWallet({
        userId: user.id,
        sessionId: sessionRes.session.id,
        pin: '123456',
        confirmPin: '123456',
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toThrow();

    await prisma.authSession.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
  });
});
