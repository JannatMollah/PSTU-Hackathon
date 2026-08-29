/**
 * Validation schemas for Authentication and Onboarding (PRD §6.2, §14.2, §14.3).
 */

import { z } from 'zod';

/** 6-digit numeric PIN schema. */
export const pinSchema = z
  .string()
  .regex(/^[0-9]{6}$/, 'PIN must be exactly 6 digits');

/** PIN setup schema requiring exact match. */
export const pinSetupSchema = z
  .object({
    pin: pinSchema,
    confirmPin: pinSchema,
  })
  .refine((v) => v.pin === v.confirmPin, {
    message: 'PIN confirmation does not match.',
    path: ['confirmPin'],
  });

export type PinSetupInput = z.infer<typeof pinSetupSchema>;

/** Validated relative returnTo path starting with `/` and max 500 chars. */
export const returnToSchema = z
  .string()
  .max(500)
  .refine((v) => v.startsWith('/') && !v.startsWith('//') && !v.includes('\\'), {
    message: 'returnTo must be a safe relative path starting with /',
  })
  .optional();

export const googleStartQuerySchema = z.object({
  returnTo: returnToSchema,
});

export type GoogleStartQuery = z.infer<typeof googleStartQuerySchema>;

export const googleCallbackQuerySchema = z.object({
  code: z.string().min(1, 'Authorization code is required').optional(),
  state: z.string().min(1, 'State parameter is required'),
  error: z.string().optional(),
  error_description: z.string().optional(),
});

export type GoogleCallbackQuery = z.infer<typeof googleCallbackQuerySchema>;
