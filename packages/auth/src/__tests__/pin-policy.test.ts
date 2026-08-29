import { describe, expect, it } from 'vitest';
import { validatePinPolicy, isSequential, isRepeatedDigits, isRepeatedPattern } from '../pin-policy.js';

describe('PIN Policy Validation', () => {
  it('should accept valid non-trivial 6-digit PINs', () => {
    const validPins = ['381947', '729401', '814925', '937104', '482019', '593821'];
    for (const pin of validPins) {
      const result = validatePinPolicy(pin);
      expect(result.valid).toBe(true);
      expect(result.error).toBeUndefined();
    }
  });

  it('should reject PINs that are not exactly 6 digits', () => {
    const invalidLengths = ['', '123', '12345', '1234567', 'abc', '12345a', '12 456'];
    for (const pin of invalidLengths) {
      const result = validatePinPolicy(pin);
      expect(result.valid).toBe(false);
      expect(result.error).toContain('6 digits');
    }
  });

  it('should reject trivial denylisted PINs', () => {
    const denylisted = ['000000', '123456', '654321', '112233', '121212', '123123', '111222', '987654'];
    for (const pin of denylisted) {
      const result = validatePinPolicy(pin);
      expect(result.valid).toBe(false);
    }
  });

  it('should detect sequential numbers correctly', () => {
    expect(isSequential('123456')).toBe(true);
    expect(isSequential('234567')).toBe(true);
    expect(isSequential('654321')).toBe(true);
    expect(isSequential('543210')).toBe(true);
    expect(isSequential('987654')).toBe(true);
    expect(isSequential('482019')).toBe(false);
  });

  it('should detect repeated identical digits', () => {
    expect(isRepeatedDigits('111111')).toBe(true);
    expect(isRepeatedDigits('999999')).toBe(true);
    expect(isRepeatedDigits('000000')).toBe(true);
    expect(isRepeatedDigits('111112')).toBe(false);
  });

  it('should detect repeated patterns', () => {
    expect(isRepeatedPattern('121212')).toBe(true);
    expect(isRepeatedPattern('123123')).toBe(true);
    expect(isRepeatedPattern('112233')).toBe(true);
    expect(isRepeatedPattern('814925')).toBe(false);
  });
});
