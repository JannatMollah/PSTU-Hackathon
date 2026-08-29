/**
 * Cleanup Sweeper Worker Job (PRD §8.3, §12, §18).
 */
import {
  sweepExpiredIdempotencyKeys,
  sweepExpiredMoneyRequests,
  sweepExpiredSessions,
} from '@repo/domain';

export async function runCleanupCycle(): Promise<void> {
  try {
    const [idemRes, reqRes, sessRes] = await Promise.all([
      sweepExpiredIdempotencyKeys(),
      sweepExpiredMoneyRequests(),
      sweepExpiredSessions(),
    ]);

    if (idemRes.sweptCount > 0 || reqRes.sweptCount > 0 || sessRes.sweptCount > 0) {
      console.log(
        `[Cleanup] Swept: ${idemRes.sweptCount} idempotency keys, ${reqRes.sweptCount} expired requests, ${sessRes.sweptCount} expired sessions`,
      );
    }
  } catch (err) {
    console.error('[Cleanup] Error running cleanup cycle:', err);
  }
}
