import { describe, expect, it } from 'vitest';
import { hashPin, verifyPin, redactSensitiveData } from '../pin.js';

describe('Argon2id PIN Hashing & Verification', () => {
  const testPepper = 'test_secret_pepper_123';
  // Use fast test parameters
  const testParams = {
    iterations: 2,
    memorySize: 1024, // 1 MB for fast test execution
    parallelism: 1,
    hashLength: 32,
  };

  it('should hash and successfully verify a valid PIN', async () => {
    const pin = '839201';
    const hash = await hashPin(pin, testPepper, testParams);

    expect(hash).toContain('$argon2id$');
    const isValid = await verifyPin(pin, hash, testPepper);
    expect(isValid).toBe(true);
  });

  it('should fail verification with wrong PIN or wrong pepper', async () => {
    const pin = '839201';
    const hash = await hashPin(pin, testPepper, testParams);

    const isWrongPinValid = await verifyPin('839202', hash, testPepper);
    expect(isWrongPinValid).toBe(false);

    const isWrongPepperValid = await verifyPin(pin, hash, 'wrong_pepper');
    expect(isWrongPepperValid).toBe(false);
  });

  it('should redact sensitive PIN and token fields from objects', () => {
    const sensitivePayload = {
      userId: 'user_123',
      pin: '839201',
      confirmPin: '839201',
      currentPin: '839201',
      newPin: '948201',
      pinHash: '$argon2id$...',
      nested: {
        accessToken: 'jwt.token.here',
        refreshToken: 'refresh_secret',
        safeProperty: 'visible',
      },
    };

    const redacted = redactSensitiveData(sensitivePayload);

    expect(redacted.pin).toBe('[REDACTED]');
    expect(redacted.confirmPin).toBe('[REDACTED]');
    expect(redacted.currentPin).toBe('[REDACTED]');
    expect(redacted.newPin).toBe('[REDACTED]');
    expect(redacted.pinHash).toBe('[REDACTED]');
    expect(redacted.nested.accessToken).toBe('[REDACTED]');
    expect(redacted.nested.refreshToken).toBe('[REDACTED]');
    expect(redacted.nested.safeProperty).toBe('visible');
    expect(redacted.userId).toBe('user_123');
  });
});
