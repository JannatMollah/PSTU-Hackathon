/**
 * Validation schemas for Transfers (PRD §9.2, §14.5, Part 3 §3.5).
 */
import { z } from 'zod';
import { emailSchema, moneyStringSchema, noteSchema, MIN_AMOUNT_POISHA } from './common.js';

export const createTransferSchema = z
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

export type CreateTransferInput = z.infer<typeof createTransferSchema>;
