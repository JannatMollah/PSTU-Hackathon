/**
 * Application service integration point.
 *
 * Part 1: re-exports the domain package (roadmap item 8 — the `@repo/domain`
 * skeleton must be importable from `apps/api`). Feature services land in later
 * parts:
 *   - PART 2: onboarding/auth services (Google OIDC, sessions, PIN)
 *   - PART 3: wallet/transfer/money-request/transaction services
 *   - PART 4: notification/reconciliation/cleanup services
 *
 * These compose the ledger primitives from `@repo/domain` inside the
 * `withTx(...)` transaction helper from `@repo/database`.
 */
export * from '@repo/domain';
