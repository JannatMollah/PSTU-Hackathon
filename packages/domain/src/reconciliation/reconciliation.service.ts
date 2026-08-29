/**
 * Reconciliation Domain Service (PRD §9.5, Part 4 §4.6.5).
 *
 * Implements continuous ledger-to-projection integrity verification,
 * zero-drift assertions, and automated discrepancy flagging.
 */
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma, withTx } from '@repo/database';
import type { ReconciliationRunType, ReconciliationRunStatus } from '@repo/database';

export interface RunReconciliationResult {
  runId: string;
  executionKey: string;
  status: ReconciliationRunStatus;
  checkedCount: number;
  exceptionCount: number;
  driftDetected: boolean;
  startedAt: string;
  completedAt: string | null;
  summary: Record<string, unknown>;
}

export async function runReconciliation(
  type: ReconciliationRunType = 'FULL',
): Promise<RunReconciliationResult> {
  const executionKey = randomUUID();
  const startedAt = new Date();

  // 1. Create reconciliation run record in RUNNING state
  const run = await prisma.reconciliationRun.create({
    data: {
      executionKey,
      type,
      status: 'RUNNING',
      scope: { currency: 'BDT' },
      startedAt,
      checkedCount: 0n,
      exceptionCount: 0n,
      summary: {},
    },
  });

  let checkedCount = 0;
  let exceptionCount = 0;
  const exceptionsToInsert: Array<{
    category: string;
    ledgerAccountId: string;
    expectedValue: string;
    actualValue: string;
    details: Record<string, unknown>;
  }> = [];

  try {
    // 2. Fetch all wallets with their ledger accounts
    const wallets = await prisma.wallet.findMany({
      include: {
        ledgerAccount: true,
      },
    });

    // 3. For each wallet, re-calculate true balance from append-only ledger entries
    for (const wallet of wallets) {
      checkedCount++;

      // In double-entry accounting for WALLET_LIABILITY:
      // Credits increase liability (money into user wallet), Debits decrease liability (money out).
      // True balance = SUM(credits) - SUM(debits)
      const aggregates = await prisma.$queryRaw<Array<{ sum: bigint | null }>>`
        SELECT
          COALESCE(
            SUM(CASE WHEN side = 'CREDIT' THEN amount_poisha ELSE -amount_poisha END),
            0
          )::bigint AS sum
        FROM ledger_entries
        WHERE ledger_account_id = ${wallet.ledgerAccountId}::uuid
      `;

      const recomputedBalancePoisha = aggregates[0]?.sum ?? 0n;
      const materializedBalancePoisha = wallet.availableBalancePoisha;

      if (recomputedBalancePoisha !== materializedBalancePoisha) {
        exceptionCount++;
        exceptionsToInsert.push({
          category: 'BALANCE_DRIFT',
          ledgerAccountId: wallet.ledgerAccountId,
          expectedValue: recomputedBalancePoisha.toString(),
          actualValue: materializedBalancePoisha.toString(),
          details: {
            walletId: wallet.id,
            userId: wallet.userId,
            driftPoisha: (materializedBalancePoisha - recomputedBalancePoisha).toString(),
          },
        });
      }
    }

    // 4. Verify Platform DEMO_FUNDING_EQUITY account
    const platformAccount = await prisma.ledgerAccount.findFirst({
      where: { type: 'DEMO_FUNDING_EQUITY', currency: 'BDT' },
    });

    if (platformAccount) {
      checkedCount++;
      // For DEMO_FUNDING_EQUITY (Contra/Equity Account):
      // Debited when demo money is minted to user liability accounts.
      const equityAgg = await prisma.$queryRaw<Array<{ sum: bigint | null }>>`
        SELECT
          COALESCE(
            SUM(CASE WHEN side = 'DEBIT' THEN amount_poisha ELSE -amount_poisha END),
            0
          )::bigint AS sum
        FROM ledger_entries
        WHERE ledger_account_id = ${platformAccount.id}::uuid
      `;

      const totalMintedEquity = equityAgg[0]?.sum ?? 0n;

      // Sum of all wallet balances must equal total minted equity
      const totalWalletBalances = wallets.reduce(
        (acc, w) => acc + w.availableBalancePoisha,
        0n,
      );

      if (totalMintedEquity !== totalWalletBalances) {
        exceptionCount++;
        exceptionsToInsert.push({
          category: 'PLATFORM_EQUITY_DRIFT',
          ledgerAccountId: platformAccount.id,
          expectedValue: totalWalletBalances.toString(),
          actualValue: totalMintedEquity.toString(),
          details: {
            totalMintedEquity: totalMintedEquity.toString(),
            totalWalletBalances: totalWalletBalances.toString(),
            driftPoisha: (totalMintedEquity - totalWalletBalances).toString(),
          },
        });
      }
    }

    // 5. Persist exceptions and update run status
    const completedAt = new Date();
    const summary = {
      checkedCount,
      exceptionCount,
      driftDetected: exceptionCount > 0,
      executionDurationMs: completedAt.getTime() - startedAt.getTime(),
    };

    await withTx(async (tx) => {
      if (exceptionsToInsert.length > 0) {
        await tx.reconciliationException.createMany({
          data: exceptionsToInsert.map((exc) => ({
            runId: run.id,
            category: exc.category,
            ledgerAccountId: exc.ledgerAccountId,
            expectedValue: exc.expectedValue,
            actualValue: exc.actualValue,
            details: exc.details as Prisma.InputJsonValue,
            status: 'OPEN',
          })),
        });
      }

      await tx.reconciliationRun.update({
        where: { id: run.id },
        data: {
          status: 'COMPLETED',
          completedAt,
          checkedCount: BigInt(checkedCount),
          exceptionCount: BigInt(exceptionCount),
          summary,
        },
      });
    });

    return {
      runId: run.id,
      executionKey,
      status: 'COMPLETED',
      checkedCount,
      exceptionCount,
      driftDetected: exceptionCount > 0,
      startedAt: startedAt.toISOString(),
      completedAt: completedAt.toISOString(),
      summary,
    };
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    await prisma.reconciliationRun.update({
      where: { id: run.id },
      data: {
        status: 'FAILED',
        completedAt: new Date(),
        errorMessage,
      },
    });

    throw err;
  }
}
