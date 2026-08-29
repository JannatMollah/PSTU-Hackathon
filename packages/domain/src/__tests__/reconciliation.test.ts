import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '@repo/database';
import { runReconciliation } from '../reconciliation/reconciliation.service.js';

describe('Reconciliation Domain Service (Part 4)', () => {
  let testWalletId: string;
  let originalBalance: bigint;

  beforeAll(async () => {
    // Locate any existing active wallet
    const wallet = await prisma.wallet.findFirst({
      where: { status: 'ACTIVE' },
    });
    if (wallet) {
      testWalletId = wallet.id;
      originalBalance = wallet.availableBalancePoisha;
    }
  });

  afterAll(async () => {
    // Restore wallet balance if modified
    if (testWalletId && originalBalance !== undefined) {
      await prisma.wallet.update({
        where: { id: testWalletId },
        data: { availableBalancePoisha: originalBalance },
      });
    }
  });

  it('1. should complete reconciliation run cleanly without drift on valid ledger', async () => {
    const result = await runReconciliation('FULL');

    expect(result.runId).toBeDefined();
    expect(result.status).toBe('COMPLETED');
    expect(result.checkedCount).toBeGreaterThan(0);
    expect(result.driftDetected).toBe(false);
    expect(result.exceptionCount).toBe(0);
  });

  it('2. should detect balance drift, insert exception, and flag driftDetected when wallet is corrupted', async () => {
    if (!testWalletId) return;

    // Intentionally corrupt wallet projection balance
    await prisma.wallet.update({
      where: { id: testWalletId },
      data: { availableBalancePoisha: originalBalance + 50000n },
    });

    const result = await runReconciliation('FULL');

    expect(result.status).toBe('COMPLETED');
    expect(result.driftDetected).toBe(true);
    expect(result.exceptionCount).toBeGreaterThan(0);

    // Verify exception record created
    const exceptions = await prisma.reconciliationException.findMany({
      where: { runId: result.runId },
    });

    expect(exceptions.length).toBeGreaterThan(0);
    expect(exceptions.some((e) => e.category === 'BALANCE_DRIFT')).toBe(true);

    // Restore original balance
    await prisma.wallet.update({
      where: { id: testWalletId },
      data: { availableBalancePoisha: originalBalance },
    });

    // Re-run reconciliation should now be clean
    const cleanResult = await runReconciliation('FULL');
    expect(cleanResult.driftDetected).toBe(false);
  });
});
