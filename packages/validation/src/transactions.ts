/**
 * Validation schemas for Financial Transactions and History (PRD §14.5, Part 3 §3.5).
 */
import { z } from 'zod';

export const listTransactionsQuerySchema = z
  .object({
    cursor: z.string().max(128).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    direction: z.enum(['INCOMING', 'OUTGOING', 'SENT', 'RECEIVED']).optional(),
    type: z
      .enum([
        'TRANSFER',
        'MONEY_REQUEST_PAYMENT',
        'INITIAL_FUNDING',
        'P2P_TRANSFER',
        'REQUEST_PAYMENT',
        'REVERSAL',
      ])
      .optional(),
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
    search: z.string().trim().max(120).optional(),
    minAmountPoisha: z.string().regex(/^[0-9]+$/).optional(),
    maxAmountPoisha: z.string().regex(/^[0-9]+$/).optional(),
    sort: z.enum(['newest', 'oldest', 'NEWEST', 'OLDEST']).optional(),
  })
  .refine(
    (v) => {
      if (v.from && v.to) {
        return new Date(v.from) <= new Date(v.to);
      }
      return true;
    },
    {
      message: "'from' date must be earlier than or equal to 'to' date",
      path: ['from'],
    },
  );

export type ListTransactionsQuery = z.infer<typeof listTransactionsQuerySchema>;

export const transactionIdParamSchema = z.object({
  transactionId: z.string().uuid('Invalid transaction ID'),
});

export type TransactionIdParam = z.infer<typeof transactionIdParamSchema>;
