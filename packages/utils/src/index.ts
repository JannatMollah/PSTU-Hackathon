/**
 * Shared utilities for Demo Digital Wallet.
 *
 * Error base classes (AppError + PRD error codes) live here.
 * PRD-specific utilities are added per implementation part:
 *   - PART 1: money (poisha ⇄ decimal string, BDT display), reference
 *             (TXN-/REQ- ULIDs, req_ request ids), idempotency fingerprint
 *   - PART 3: cursor encode/decode helpers
 *   - PART 4: metrics/logging helpers
 */
export * from './errors.js';
