/**
 * Server-Sent Events (SSE) Connection Hub (PRD §13.3, §18.3, Part 4 §4.6.3).
 *
 * In-memory connection registry per user. Broadcasts real-time events (`notification.created`,
 * `balance.updated`) and maintains connection health via periodic heartbeat frames.
 */
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { setSseBroadcaster } from '@repo/domain';

interface SseClient {
  id: string;
  userId: string;
  res: Response;
  connectedAt: Date;
}

class SseHub {
  private clients = new Map<string, Set<SseClient>>();
  private heartbeatTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.startHeartbeat();

    // Register SSE broadcaster with the domain notification consumer
    setSseBroadcaster((userId, eventName, data) => {
      this.sendToUser(userId, eventName, data);
    });
  }

  /**
   * Register a new client SSE response stream.
   */
  public addClient(userId: string, res: Response, lastEventId?: string): () => void {
    const clientId = randomUUID();
    const client: SseClient = {
      id: clientId,
      userId,
      res,
      connectedAt: new Date(),
    };

    let userClients = this.clients.get(userId);
    if (!userClients) {
      userClients = new Set();
      this.clients.set(userId, userClients);
    }
    userClients.add(client);

    // Initial connected event
    this.sendRaw(res, {
      id: clientId,
      event: 'connected',
      data: {
        status: 'CONNECTED',
        connectedAt: client.connectedAt.toISOString(),
        lastEventId: lastEventId ?? null,
      },
    });

    const cleanup = () => {
      const current = this.clients.get(userId);
      if (current) {
        current.delete(client);
        if (current.size === 0) {
          this.clients.delete(userId);
        }
      }
    };

    res.on('close', cleanup);
    res.on('finish', cleanup);

    return cleanup;
  }

  /**
   * Send a typed SSE event to all connected sessions for a specific user.
   */
  public sendToUser(userId: string, event: string, data: Record<string, unknown>): void {
    const userClients = this.clients.get(userId);
    if (!userClients || userClients.size === 0) {
      return;
    }

    const eventId = randomUUID();
    for (const client of userClients) {
      this.sendRaw(client.res, {
        id: eventId,
        event,
        data,
      });
    }
  }

  /**
   * Send an SSE event frame formatted according to W3C EventSource spec.
   */
  private sendRaw(res: Response, payload: { id?: string; event?: string; data: unknown }): void {
    try {
      if (payload.id) {
        res.write(`id: ${payload.id}\n`);
      }
      if (payload.event) {
        res.write(`event: ${payload.event}\n`);
      }
      res.write(`data: ${JSON.stringify(payload.data)}\n\n`);
      const flushableRes = res as unknown as { flush?: () => void };
      if (typeof flushableRes.flush === 'function') {
        flushableRes.flush();
      }
    } catch {
      // Stream error handled by socket close
    }
  }

  /**
   * Periodic 15s heartbeat to prevent proxies/NATs from dropping idle connections.
   */
  private startHeartbeat(): void {
    if (this.heartbeatTimer) return;

    this.heartbeatTimer = setInterval(() => {
      for (const [, userClients] of this.clients) {
        for (const client of userClients) {
          try {
            client.res.write(': heartbeat\n\n');
          } catch {
            // Socket drop handled on close
          }
        }
      }
    }, 15_000);

    if (this.heartbeatTimer.unref) {
      this.heartbeatTimer.unref();
    }
  }

  public getConnectedUserCount(): number {
    return this.clients.size;
  }

  public getTotalConnectionCount(): number {
    let total = 0;
    for (const [, set] of this.clients) {
      total += set.size;
    }
    return total;
  }
}

export const sseHub = new SseHub();
