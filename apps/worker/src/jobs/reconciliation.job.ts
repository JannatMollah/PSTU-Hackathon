/**
 * Reconciliation Worker Job (PRD §9.5, Part 4 §4.6.5).
 */
import { runReconciliation } from '@repo/domain';

export async function runReconciliationCycle(): Promise<void> {
  try {
    const result = await runReconciliation('FULL');
    console.log(
      `[Reconciliation] Run ${result.runId} completed. Checked: ${result.checkedCount}, Exceptions: ${result.exceptionCount}`,
    );
  } catch (err) {
    console.error('[Reconciliation] Error running reconciliation:', err);
  }
}
