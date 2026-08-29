/**
 * User profile schemas.
 *
 * PART 1: `PATCH /me` — update profile name (PRD §14.2).
 */
import { z } from 'zod';

export const updateMeSchema = z.object({
    name: z.string().trim().min(1).max(100),
});

export type UpdateMeInput = z.infer<typeof updateMeSchema>;
