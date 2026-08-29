try {
  if (typeof process.loadEnvFile === 'function') {
    process.loadEnvFile();
  }
} catch {
  // Ignore if .env not found
}

if (!process.env['DATABASE_URL']) {
  process.env['DATABASE_URL'] = 'postgresql://postgres:jmjm@localhost:5432/pstu_hackathon';
}

import { PrismaClient } from '@prisma/client';

/**
 * Singleton Prisma client.
 *
 * In development, Next.js hot-reloads clear the Node.js module cache,
 * which would create a new PrismaClient on every reload and eventually
 * exhaust database connections. This pattern caches the client on `globalThis`
 * to prevent that.
 */

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env['NODE_ENV'] === 'development' ? ['query', 'error', 'warn'] : ['error'],
  });

if (process.env['NODE_ENV'] !== 'production') {
  globalForPrisma.prisma = prisma;
}

// Re-export Prisma types for convenience
export { PrismaClient } from '@prisma/client';
export type * from '@prisma/client';

// Transaction helper (withTx) with bounded P2034 retry
export { withTx } from './transaction.js';
export type { WithTxOptions } from './transaction.js';
