/**
 * Domain layer for Demo Digital Wallet.
 *
 * Implements core domain services:
 * - Auth & session lifecycle (flow context, identity, session)
 * - Onboarding & PIN setup
 * - Wallet factory, locking, & ledger funding
 * - Idempotency engine
 * - Atomic transfers
 * - Money requests state machine
 * - Transaction history & cursor pagination
 * - Outbox relay & notification consumers
 * - PIN change & reset
 * - Reconciliation engine
 * - Cleanup sweepers
 */

import { registerOutboxHandler } from './outbox/outbox-relay.service.js';
import { handleOutboxNotificationEvent } from './notification/notification.consumer.js';

// Wire default notification consumer to outbox relay
registerOutboxHandler('*', handleOutboxNotificationEvent);

export * from './tx.js';
export * from './auth/flow-context.service.js';
export * from './auth/identity.service.js';
export * from './auth/session.service.js';
export * from './wallet/wallet.factory.js';
export * from './wallet/wallet.service.js';
export * from './ledger/accounts.js';
export * from './ledger/funding.service.js';
export * from './ledger/ledger.service.js';
export * from './onboarding/onboarding.service.js';
export * from './idempotency/idempotency.service.js';
export * from './transfer/transfer.service.js';
export * from './money-request/money-request.service.js';
export * from './history/history.service.js';
export * from './outbox/outbox-relay.service.js';
export * from './notification/notification.service.js';
export * from './notification/notification.consumer.js';
export * from './pin/pin-change.service.js';
export * from './pin/pin-reset.service.js';
export * from './reconciliation/reconciliation.service.js';
export * from './cleanup/cleanup.jobs.js';
