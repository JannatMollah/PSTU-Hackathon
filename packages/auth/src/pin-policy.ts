/**
 * PIN policy validation and denylist for Demo Digital Wallet (PRD §6.2, §14.3, §16.4).
 *
 * Requirements:
 * - Exactly 6 digits (numeric only).
 * - No trivial sequences (e.g. 123456, 654321).
 * - No repeated single digits (e.g. 111111, 000000).
 * - No repeated digit pairs or triplets (e.g. 121212, 123123, 112233).
 * - Explicit denylist of common and birth-year like patterns.
 */

export const PIN_REGEX = /^[0-9]{6}$/;

/** Notorious 6-digit PINs commonly found in top leaked PIN lists. */
export const TRIVIAL_PINS = new Set<string>([
  '000000',
  '111111',
  '222222',
  '333333',
  '444444',
  '555555',
  '666666',
  '777777',
  '888888',
  '999999',
  '123456',
  '654321',
  '123123',
  '112233',
  '121212',
  '111222',
  '222111',
  '012345',
  '543210',
  '987654',
  '456789',
  '159753',
  '753951',
  '159357',
  '357159',
  '147258',
  '258369',
  '369258',
  '963852',
  '852963',
  '741852',
  '123321',
  '654456',
  '135790',
  '246800',
  '001122',
  '000111',
]);

/** Check if PIN contains an arithmetic ascending or descending sequence of 6 digits. */
export function isSequential(pin: string): boolean {
  if (pin.length !== 6) return false;
  let isAscending = true;
  let isDescending = true;
  for (let i = 1; i < pin.length; i++) {
    const prev = Number(pin[i - 1]);
    const curr = Number(pin[i]);
    if (curr !== (prev + 1) % 10) {
      isAscending = false;
    }
    if (curr !== (prev - 1 + 10) % 10) {
      isDescending = false;
    }
  }
  return isAscending || isDescending;
}

/** Check if PIN consists of all repeated identical digits. */
export function isRepeatedDigits(pin: string): boolean {
  if (pin.length !== 6) return false;
  return pin.split('').every((char) => char === pin[0]);
}

/** Check if PIN consists of repeated 2-digit or 3-digit patterns (e.g. 121212, 123123). */
export function isRepeatedPattern(pin: string): boolean {
  if (pin.length !== 6) return false;
  // 2-digit pattern: ABABAB
  if (pin[0] === pin[2] && pin[2] === pin[4] && pin[1] === pin[3] && pin[3] === pin[5]) {
    return true;
  }
  // 3-digit pattern: ABCABC
  if (pin.slice(0, 3) === pin.slice(3, 6)) {
    return true;
  }
  // Pairs: AABBCC
  if (pin[0] === pin[1] && pin[2] === pin[3] && pin[4] === pin[5]) {
    return true;
  }
  return false;
}

export interface PinPolicyValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Validates a PIN string against all policy rules.
 */
export function validatePinPolicy(pin: string): PinPolicyValidationResult {
  if (typeof pin !== 'string' || !PIN_REGEX.test(pin)) {
    return { valid: false, error: 'PIN must be exactly 6 digits (0-9).' };
  }

  if (TRIVIAL_PINS.has(pin)) {
    return { valid: false, error: 'PIN is too common or easily guessable.' };
  }

  if (isRepeatedDigits(pin)) {
    return { valid: false, error: 'PIN cannot consist of all identical digits.' };
  }

  if (isSequential(pin)) {
    return { valid: false, error: 'PIN cannot be a sequential series of numbers.' };
  }

  if (isRepeatedPattern(pin)) {
    return { valid: false, error: 'PIN cannot follow a simple repeating pattern.' };
  }

  return { valid: true };
}
