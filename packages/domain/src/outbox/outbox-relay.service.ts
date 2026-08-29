/**
 * Outbox Relay Service (PRD §18.1, Part 4 §4.6.1).
 *
 * Implements transactional outbox event emission, reliable SKIP LOCKED batch
 * processing, and dispatching to registered consumers (notifications, SSE, worker).
 */
import { Prisma } from '@prisma/client';
import { prisma, withTx } from '@repo/database';
import type { OutboxEvent, OutboxStatus } from '@repo/database';

export interface EmitOutboxEventInput {
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payload: Record<string, unknown>;
  schemaVersion?: number;
}

/**
 * Emits an outbox event inside the caller's database transaction.
 * Guarantees that business state changes and event creation commit atomically.
 */
export async function emitOutboxEvent(
  tx: Prisma.TransactionClient,
  input: EmitOutboxEventInput,
): Promise<OutboxEvent> {
  const event = await tx.outboxEvent.create({
    data: {
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      eventType: input.eventType,
      schemaVersion: input.schemaVersion ?? 1,
      payload: input.payload as Prisma.InputJsonValue,
      status: 'PENDING',
      attempts: 0,
      availableAt: new Date(),
    },
  });

  return event;
}

export type OutboxEventHandler = (event: OutboxEvent) => Promise<void>;

const eventHandlers = new Map<string, OutboxEventHandler[]>();

/**
 * Register a domain event handler for a specific eventType or '*' (wildcard).
 */
export function registerOutboxHandler(eventType: string, handler: OutboxEventHandler): () => void {
  const handlers = eventHandlers.get(eventType) ?? [];
  handlers.push(handler);
  eventHandlers.set(eventType, handlers);

  return () => {
    const list = eventHandlers.get(eventType);
    if (list) {
      const idx = list.indexOf(handler);
      if (idx !== -1) list.splice(idx, 1);
    }
  };
}

export interface ProcessOutboxOptions {
  batchSize?: number;
  maxAttempts?: number;
}

export interface ProcessOutboxResult {
  processedCount: number;
  publishedCount: number;
  failedCount: number;
}

/**
 * Polls for pending outbox events using `FOR UPDATE SKIP LOCKED`, dispatches to
 * registered handlers, and transitions status to `PUBLISHED` or `FAILED`.
 */
export async function processOutboxBatch(
  opts?: ProcessOutboxOptions,
): Promise<ProcessOutboxResult> {
  const batchSize = opts?.batchSize ?? 100;
  const maxAttempts = opts?.maxAttempts ?? 5;
  const now = new Date();

  // 1. Claim a batch of pending events with SKIP LOCKED
  const claimedEvents = await withTx(async (tx) => {
    const rows = await tx.$queryRaw<OutboxEvent[]>`
      SELECT
        id,
        aggregate_type AS "aggregateType",
        aggregate_id AS "aggregateId",
        event_type AS "eventType",
        schema_version AS "schemaVersion",
        payload,
        status,
        attempts,
        available_at AS "availableAt",
        published_at AS "publishedAt",
        last_error AS "lastError",
        created_at AS "createdAt",
        updated_at AS "updatedAt"
      FROM outbox_events
      WHERE status = 'PENDING'
        AND available_at <= ${now}
      ORDER BY created_at ASC
      LIMIT ${batchSize}
      FOR UPDATE SKIP LOCKED
    `;

    return rows;
  });

  if (claimedEvents.length === 0) {
    return { processedCount: 0, publishedCount: 0, failedCount: 0 };
  }

  let publishedCount = 0;
  let failedCount = 0;

  for (const event of claimedEvents) {
    const handlers = [
      ...(eventHandlers.get(event.eventType) ?? []),
      ...(eventHandlers.get('*') ?? []),
    ];

    try {
      // Execute all registered handlers sequentially
      for (const handler of handlers) {
        await handler(event);
      }

      // Mark event as PUBLISHED
      await prisma.outboxEvent.update({
        where: { id: event.id },
        data: {
          status: 'PUBLISHED',
          publishedAt: new Date(),
          updatedAt: new Date(),
        },
      });

      publishedCount++;
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      const newAttempts = event.attempts + 1;
      const isDeadLetter = newAttempts >= maxAttempts;
      const nextStatus: OutboxStatus = isDeadLetter ? 'FAILED' : 'PENDING';

      // Exponential backoff: 2^attempts seconds
      const backoffMs = Math.min(Math.pow(2, newAttempts) * 1000, 60_000);
      const nextAvailableAt = new Date(Date.now() + backoffMs);

      await prisma.outboxEvent.update({
        where: { id: event.id },
        data: {
          status: nextStatus,
          attempts: newAttempts,
          lastError: errorMessage,
          availableAt: nextAvailableAt,
          updatedAt: new Date(),
        },
      });

      failedCount++;
    }
  }

  return {
    processedCount: claimedEvents.length,
    publishedCount,
    failedCount,
  };
}
