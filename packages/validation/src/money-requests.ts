/**
 * Validation schemas for Money Requests (PRD §8.3, §14.6, Part 3 §3.5).
 */
import { z } from 'zod';
import { emailSchema, moneyStringSchema, noteSchema, MIN_AMOUNT_POISHA } from './common.js';
import { pinSchema } from './auth.js';

export const createMoneyRequestSchema = z
  .object({
    recipientEmail: emailSchema,
    amount: moneyStringSchema,
    note: noteSchema,
  })
  .refine((v) => {
    try {
      return BigInt(v.amount) >= MIN_AMOUNT_POISHA;
    } catch {
      return false;
    }
  }, {
    message: 'amount must be positive (min 1 poisha)',
    path: ['amount'],
  });

export type CreateMoneyRequestInput = z.infer<typeof createMoneyRequestSchema>;

export const acceptMoneyRequestSchema = z.object({
  pin: pinSchema,
});

export type AcceptMoneyRequestInput = z.infer<typeof acceptMoneyRequestSchema>;

export const declineMoneyRequestSchema = z.object({
  reason: z.string().trim().max(140).optional(),
});

export type DeclineMoneyRequestInput = z.infer<typeof declineMoneyRequestSchema>;

export const listMoneyRequestsQuerySchema = z.object({
  status: z.enum(['PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'EXPIRED']).optional(),
  direction: z.enum(['SENT', 'RECEIVED']).optional(),
  box: z.enum(['incoming', 'outgoing', 'INCOMING', 'OUTGOING']).optional(),
  cursor: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListMoneyRequestsQuery = z.infer<typeof listMoneyRequestsQuerySchema>;

export const moneyRequestIdParamSchema = z.object({
  requestId: z.string().uuid('Invalid money request ID'),
});

export type MoneyRequestIdParam = z.infer<typeof moneyRequestIdParamSchema>;
