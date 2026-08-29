/**
 * Validation schemas for Wallet and User Discovery (PRD §14.4, Part 3 §3.5).
 */
import { z } from 'zod';

export const userSearchQuerySchema = z.object({
  email: z.string().trim().min(1, 'Search query cannot be empty').max(320).transform((v) => v.toLowerCase()),
});

export type UserSearchQuery = z.infer<typeof userSearchQuerySchema>;
