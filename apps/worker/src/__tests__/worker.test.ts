import { describe, it, expect } from 'vitest';
import { runOutboxRelayCycle } from '../jobs/outbox.job.js';
import { runCleanupCycle } from '../jobs/cleanup.job.js';
import { runReconciliationCycle } from '../jobs/reconciliation.job.js';

describe('Worker Jobs (Part 4)', () => {
  it('1. should execute outbox relay cycle without error', async () => {
    await expect(runOutboxRelayCycle()).resolves.toBeUndefined();
  });

  it('2. should execute cleanup cycle without error', async () => {
    await expect(runCleanupCycle()).resolves.toBeUndefined();
  });

  it('3. should execute reconciliation cycle without error', async () => {
    await expect(runReconciliationCycle()).resolves.toBeUndefined();
  });
});
