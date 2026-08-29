/**
 * Validation schemas for PIN change, reset, and security operations (PRD §6.2, §16.4, Part 4 §4.5).
 */
import { z } from 'zod';
import { pinSchema } from './auth.js';
import { emailSchema } from './common.js';

/** Trivial 6-digit sequences and patterns. */
const TRIVIAL_PINS = new Set<string>([
  '000000', '111111', '222222', '333333', '444444', '555555', '666666', '777777', '888888', '999999',
  '123456', '654321', '123123', '112233', '121212', '111222', '222111', '012345', '543210', '987654',
  '456789', '159753', '753951', '159357', '357159', '147258', '258369', '369258', '963852', '852963',
  '741852', '123321', '654456', '135790', '246800', '001122', '000111',
]);

function isSequential(pin: string): boolean {
  if (pin.length !== 6) return false;
  let isAscending = true;
  let isDescending = true;
  for (let i = 1; i < pin.length; i++) {
    const prev = parseInt(pin[i - 1]!, 10);
    const curr = parseInt(pin[i]!, 10);
    if (curr !== prev + 1) isAscending = false;
    if (curr !== prev - 1) isDescending = false;
  }
  return isAscending || isDescending;
}

function isRepeated(pin: string): boolean {
  if (pin.length !== 6) return false;
  // All same
  if (/^(\d)\1{5}$/.test(pin)) return true;
  // Repeated pairs: ABABAB
  if (pin[0] === pin[2] && pin[2] === pin[4] && pin[1] === pin[3] && pin[3] === pin[5]) return true;
  // Repeated triplets: ABCABC
  if (pin.slice(0, 3) === pin.slice(3, 6)) return true;
  return false;
}

function isNonTrivial(pin: string): boolean {
  return !TRIVIAL_PINS.has(pin) && !isSequential(pin) && !isRepeated(pin);
}

export const pinChangeSchema = z
  .object({
    currentPin: pinSchema,
    newPin: pinSchema,
    confirmNewPin: pinSchema,
  })
  .refine((v) => v.newPin === v.confirmNewPin, {
    message: 'New PIN and confirmation PIN do not match.',
    path: ['confirmNewPin'],
  })
  .refine((v) => v.newPin !== v.currentPin, {
    message: 'New PIN must be different from current PIN.',
    path: ['newPin'],
  })
  .refine((v) => isNonTrivial(v.newPin), {
    message: 'New PIN is too simple or predictable. Avoid sequential or repeated digits.',
    path: ['newPin'],
  });

export type PinChangeInput = z.infer<typeof pinChangeSchema>;

export const pinResetStartSchema = z.object({
  email: emailSchema.optional(),
});

export type PinResetStartInput = z.infer<typeof pinResetStartSchema>;

export const pinResetCompleteSchema = z
  .object({
    resetToken: z.string().min(16, 'Reset token must be at least 16 characters').max(256),
    newPin: pinSchema,
    confirmNewPin: pinSchema,
  })
  .refine((v) => v.newPin === v.confirmNewPin, {
    message: 'New PIN and confirmation PIN do not match.',
    path: ['confirmNewPin'],
  })
  .refine((v) => isNonTrivial(v.newPin), {
    message: 'New PIN is too simple or predictable. Avoid sequential or repeated digits.',
    path: ['newPin'],
  });

export type PinResetCompleteInput = z.infer<typeof pinResetCompleteSchema>;
