/**
 * Outbox Relay Worker Job (PRD §18.1, Part 4 §4.6.1).
 *
 * Runs recurring polling batches to process pending outbox events using SKIP LOCKED.
 */
import { processOutboxBatch } from '@repo/domain';

export async function runOutboxRelayCycle(): Promise<void> {
  try {
    const result = await processOutboxBatch({ batchSize: 100 });
    if (result.processedCount > 0) {
      console.log(
        `[OutboxRelay] Processed ${result.processedCount} events (${result.publishedCount} published, ${result.failedCount} failed)`,
      );
    }
  } catch (err) {
    console.error('[OutboxRelay] Error in relay cycle:', err);
  }
}
