import { describe, it, expect } from 'vitest';
import { assertBalancedEntries, assertPositiveAmount, sortWalletIdsForLocking } from '../tx.js';
import { generatePublicReference, TXN_REFERENCE_RE, REQ_REFERENCE_RE } from '@repo/utils';
import { getWalletLiabilityAccountCode, getDemoFundingAccountCode } from '../ledger/accounts.js';

describe('Ledger Domain Primitives (Unit)', () => {
  it('should accept balanced double-entry lines', () => {
    expect(() =>
      assertBalancedEntries([
        { ledgerAccountId: 'acc-1', side: 'DEBIT', amountPoisha: 5000n },
        { ledgerAccountId: 'acc-2', side: 'CREDIT', amountPoisha: 5000n },
      ]),
    ).not.toThrow();
  });

  it('should reject unbalanced entries', () => {
    expect(() =>
      assertBalancedEntries([
        { ledgerAccountId: 'acc-1', side: 'DEBIT', amountPoisha: 5000n },
        { ledgerAccountId: 'acc-2', side: 'CREDIT', amountPoisha: 4000n },
      ]),
    ).toThrow('Ledger entries are not balanced');
  });

  it('should reject zero or negative amounts in ledger entries', () => {
    expect(() =>
      assertBalancedEntries([
        { ledgerAccountId: 'acc-1', side: 'DEBIT', amountPoisha: 0n },
        { ledgerAccountId: 'acc-2', side: 'CREDIT', amountPoisha: 0n },
      ]),
    ).toThrow('must be positive');

    expect(() =>
      assertBalancedEntries([
        { ledgerAccountId: 'acc-1', side: 'DEBIT', amountPoisha: -100n },
        { ledgerAccountId: 'acc-2', side: 'CREDIT', amountPoisha: -100n },
      ]),
    ).toThrow('must be positive');
  });

  it('should validate positive amounts', () => {
    expect(() => assertPositiveAmount(1n)).not.toThrow();
    expect(() => assertPositiveAmount(10_000_000n)).not.toThrow();
    expect(() => assertPositiveAmount(0n)).toThrow();
    expect(() => assertPositiveAmount(-5n)).toThrow();
  });

  it('should generate valid TXN and REQ Crockford base32 references', () => {
    const txnRef = generatePublicReference('TXN');
    expect(txnRef).toMatch(TXN_REFERENCE_RE);
    expect(txnRef.startsWith('TXN-')).toBe(true);
    expect(txnRef.length).toBe(30); // 'TXN-' (4) + 26 chars

    const reqRef = generatePublicReference('REQ');
    expect(reqRef).toMatch(REQ_REFERENCE_RE);
    expect(reqRef.startsWith('REQ-')).toBe(true);
    expect(reqRef.length).toBe(30);
  });

  it('should deterministically sort wallet ids in ascending lexicographical order', () => {
    const ids = ['uuid-c', 'uuid-a', 'uuid-b', 'uuid-a'];
    const sorted = sortWalletIdsForLocking(ids);
    expect(sorted).toEqual(['uuid-a', 'uuid-b', 'uuid-c']);
  });

  it('should generate deterministic account codes', () => {
    const code = getWalletLiabilityAccountCode('user-123', 'BDT');
    expect(code).toBe('WALLET_LIABILITY_user-123_BDT');

    const platformCode = getDemoFundingAccountCode('BDT');
    expect(platformCode).toBe('DEMO_FUNDING_EQUITY_BDT');
  });
});
