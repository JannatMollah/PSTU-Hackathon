import { describe, expect, it } from 'vitest';
import {
  moneyStringSchema,
  idempotencyKeySchema,
  noteSchema,
  pinSchema,
  pinSetupSchema,
  returnToSchema,
} from '../index.js';

describe('Validation Package', () => {
  describe('moneyStringSchema', () => {
    it('should validate valid non-negative integer poisha strings', () => {
      expect(moneyStringSchema.safeParse('10050').success).toBe(true);
      expect(moneyStringSchema.safeParse('10000000').success).toBe(true);
      expect(moneyStringSchema.safeParse('0').success).toBe(true);
    });

    it('should reject invalid or negative numbers', () => {
      expect(moneyStringSchema.safeParse('-100').success).toBe(false);
      expect(moneyStringSchema.safeParse('100.50').success).toBe(false);
      expect(moneyStringSchema.safeParse('abc').success).toBe(false);
      expect(moneyStringSchema.safeParse('99999999999999999999').success).toBe(false);
    });
  });

  describe('idempotencyKeySchema', () => {
    it('should accept valid UUIDs', () => {
      expect(idempotencyKeySchema.safeParse('550e8400-e29b-41d4-a716-446655440000').success).toBe(true);
    });

    it('should reject empty or invalid keys', () => {
      expect(idempotencyKeySchema.safeParse('').success).toBe(false);
      expect(idempotencyKeySchema.safeParse('not a valid uuid with spaces!').success).toBe(false);
    });
  });

  describe('noteSchema', () => {
    it('should accept trimmed notes under 280 chars', () => {
      expect(noteSchema.safeParse('Lunch payment').success).toBe(true);
      expect(noteSchema.safeParse(undefined).success).toBe(true);
    });

    it('should reject notes exceeding 280 chars', () => {
      expect(noteSchema.safeParse('a'.repeat(281)).success).toBe(false);
    });
  });

  describe('pinSetupSchema', () => {
    it('should accept matching 6-digit PINs', () => {
      expect(pinSetupSchema.safeParse({ pin: '839201', confirmPin: '839201' }).success).toBe(true);
    });

    it('should reject mismatched PINs', () => {
      expect(pinSetupSchema.safeParse({ pin: '839201', confirmPin: '839202' }).success).toBe(false);
    });
  });

  describe('returnToSchema', () => {
    it('should accept valid relative paths', () => {
      expect(returnToSchema.safeParse('/dashboard').success).toBe(true);
      expect(returnToSchema.safeParse('/onboarding/pin').success).toBe(true);
    });

    it('should reject open redirect patterns', () => {
      expect(returnToSchema.safeParse('https://malicious.com').success).toBe(false);
      expect(returnToSchema.safeParse('//malicious.com').success).toBe(false);
    });
  });
});
