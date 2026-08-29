import { describe, expect, it } from 'vitest';
import { prisma, withTx } from '../index.js';

describe('Database Transaction Helper (withTx)', () => {
  it('should execute callback inside an interactive transaction', async () => {
    const result = await withTx(async (tx) => {
      const rows = await tx.$queryRaw<{ count: bigint }[]>`SELECT count(*)::bigint FROM system_accounts`;
      return rows[0]?.count ?? 0n;
    });

    expect(result).toBeGreaterThanOrEqual(1n);
  });

  it('should roll back changes when transaction callback throws', async () => {
    const email = `tx_rollback_${Date.now()}@example.com`;

    await expect(
      withTx(async (tx) => {
        await tx.user.create({
          data: {
            email,
            normalizedEmail: email,
            name: 'Rollback User',
            status: 'PENDING_PIN',
            pinVersion: 0,
          },
        });

        throw new Error('Simulated failure during transaction');
      }),
    ).rejects.toThrow('Simulated failure during transaction');

    // Confirm user was not committed
    const found = await prisma.user.findUnique({
      where: { normalizedEmail: email },
    });
    expect(found).toBeNull();
  });
});
