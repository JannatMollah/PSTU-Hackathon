import { describe, expect, it } from 'vitest';
import {
  parseMoneyToBigInt,
  formatPoisha,
  poishaToBdt,
  bdtDisplay,
  generatePublicReference,
  generateRequestId,
  fingerprintOperation,
} from '../index.js';

describe('Utils Package', () => {
  describe('Money utilities', () => {
    it('should parse and format poisha bigint correctly', () => {
      expect(parseMoneyToBigInt('10050')).toBe(10050n);
      expect(formatPoisha(10050n)).toBe('10050');
      expect(poishaToBdt(10050n)).toBe('100.50');
      expect(bdtDisplay(10050n)).toContain('100.50');
    });

    it('should handle large amounts accurately without precision loss', () => {
      const largeAmount = 10_000_000n; // 100,000 BDT
      expect(poishaToBdt(largeAmount)).toBe('100000.00');
    });
  });

  describe('Reference utilities', () => {
    it('should generate valid TXN and REQ public references', () => {
      const txnRef = generatePublicReference('TXN');
      expect(txnRef).toMatch(/^TXN-[0-9A-HJKMNP-TV-Z]{26}$/);

      const reqRef = generatePublicReference('REQ');
      expect(reqRef).toMatch(/^REQ-[0-9A-HJKMNP-TV-Z]{26}$/);
    });

    it('should generate valid request correlation IDs', () => {
      const reqId = generateRequestId();
      expect(reqId).toMatch(/^req_[0-9a-zA-Z]{8,}$/);
    });
  });

  describe('Idempotency fingerprinting', () => {
    it('should create deterministic SHA-256 fingerprint from canonical input', () => {
      const fp1 = fingerprintOperation({
        operation: 'PIN_SETUP',
        route: '/api/v1/security/pin/setup',
        userId: '11111111-1111-1111-1111-111111111111',
        currency: 'BDT',
        amountPoisha: 10_000_000n,
      });

      const fp2 = fingerprintOperation({
        operation: 'PIN_SETUP',
        route: '/api/v1/security/pin/setup',
        userId: '11111111-1111-1111-1111-111111111111',
        currency: 'BDT',
        amountPoisha: 10_000_000n,
      });

      expect(fp1).toBe(fp2);
      expect(fp1).toHaveLength(64);
    });
  });
});
