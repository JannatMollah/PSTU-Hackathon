import { describe, it, expect } from 'vitest';
import { fingerprintOperation, canonicalizeOperation } from '@repo/utils';

describe('Idempotency Fingerprinting (Unit)', () => {
  it('produces deterministic SHA-256 hash for identical operation inputs', () => {
    const input1 = {
      operation: 'transfer',
      route: '/api/v1/transfers',
      userId: 'usr-1',
      recipientId: 'usr-2',
      currency: 'BDT',
      amountPoisha: 5000n,
      note: 'dinner',
    };

    const input2 = {
      operation: 'transfer',
      route: '/api/v1/transfers',
      userId: 'usr-1',
      recipientId: 'usr-2',
      currency: 'BDT',
      amountPoisha: '5000',
      note: 'dinner',
    };

    expect(fingerprintOperation(input1)).toBe(fingerprintOperation(input2));
  });

  it('changes hash when any canonical parameter differs', () => {
    const base = {
      operation: 'transfer',
      route: '/api/v1/transfers',
      userId: 'usr-1',
      recipientId: 'usr-2',
      currency: 'BDT',
      amountPoisha: 5000n,
      note: 'dinner',
    };

    const diffAmount = { ...base, amountPoisha: 6000n };
    const diffRecipient = { ...base, recipientId: 'usr-3' };
    const diffNote = { ...base, note: 'lunch' };

    const baseHash = fingerprintOperation(base);
    expect(fingerprintOperation(diffAmount)).not.toBe(baseHash);
    expect(fingerprintOperation(diffRecipient)).not.toBe(baseHash);
    expect(fingerprintOperation(diffNote)).not.toBe(baseHash);
  });

  it('strictly excludes PIN or non-whitelisted properties from canonical string and hash', () => {
    const inputWithoutPin = {
      operation: 'money_request.accept',
      route: '/api/v1/money-requests/req-1/accept',
      userId: 'usr-payer',
      requestId: 'req-1',
      currency: 'BDT',
      amountPoisha: 2000n,
    };

    const inputWithPin = {
      ...inputWithoutPin,
      pin: '123456',
      secretToken: 'secret_123',
    } as any;

    expect(canonicalizeOperation(inputWithPin)).toBe(canonicalizeOperation(inputWithoutPin));
    expect(fingerprintOperation(inputWithPin)).toBe(fingerprintOperation(inputWithoutPin));
    expect(canonicalizeOperation(inputWithPin)).not.toContain('123456');
  });
});
