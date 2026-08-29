/**
 * Cursor pagination query schema (PRD §14.5).
 */
import { z } from 'zod';

export const cursorPaginationSchema = z.object({
    cursor: z.string().max(64).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type CursorPaginationQuery = z.infer<typeof cursorPaginationSchema>;
