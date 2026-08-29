/**
 * Background Worker Host (PRD §18, Part 4 §4.1, §4.2).
 *
 * Runs scheduled cycles for:
 * - Outbox relay polling (every 1s)
 * - Expiration cleanup sweepers (every 60s)
 * - Reconciliation runs (every 5m or on-demand)
 */
import { runOutboxRelayCycle } from './jobs/outbox.job.js';
import { runCleanupCycle } from './jobs/cleanup.job.js';
import { runReconciliationCycle } from './jobs/reconciliation.job.js';

let isRunning = true;

async function startWorker() {
  console.log('[Worker] Background worker host starting...');

  // 1. Outbox Relay Poller (every 1s)
  const outboxInterval = setInterval(async () => {
    if (!isRunning) return;
    await runOutboxRelayCycle();
  }, 1000);

  // 2. Cleanup Sweepers (every 60s)
  const cleanupInterval = setInterval(async () => {
    if (!isRunning) return;
    await runCleanupCycle();
  }, 60_000);

  // 3. Reconciliation (every 5 minutes)
  const reconciliationInterval = setInterval(async () => {
    if (!isRunning) return;
    await runReconciliationCycle();
  }, 300_000);

  // Initial runs
  await runOutboxRelayCycle();
  await runCleanupCycle();

  const shutdown = () => {
    console.log('[Worker] Graceful shutdown initiated...');
    isRunning = false;
    clearInterval(outboxInterval);
    clearInterval(cleanupInterval);
    clearInterval(reconciliationInterval);
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startWorker().catch((err) => {
  console.error('[Worker] Fatal error starting worker host:', err);
  process.exit(1);
});
