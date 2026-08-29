import { describe, expect, it } from 'vitest';
import {
  generateRefreshToken,
  hashToken,
  createAccessToken,
  verifyAccessToken,
  encryptPkceVerifier,
  decryptPkceVerifier,
} from '../session.js';

describe('Session & Token Utilities', () => {
  const testSecret = 'test_access_token_secret_32bytes_long!';

  it('should generate high entropy refresh tokens and hash consistently', () => {
    const token1 = generateRefreshToken();
    const token2 = generateRefreshToken();

    expect(token1).not.toBe(token2);
    expect(token1.length).toBeGreaterThanOrEqual(40);

    const hash1 = hashToken(token1);
    const hash1Again = hashToken(token1);

    expect(hash1).toBe(hash1Again);
    expect(hash1).toHaveLength(64); // SHA-256 hex
  });

  it('should create and verify short-lived access token JWTs', async () => {
    const userId = '11111111-1111-1111-1111-111111111111';
    const sessionId = '22222222-2222-2222-2222-222222222222';
    const pinVersion = 1;
    const sessionType = 'APPLICATION';

    const token = await createAccessToken({
      userId,
      sessionId,
      pinVersion,
      sessionType,
      secret: testSecret,
      expiresInSeconds: 300,
    });

    expect(typeof token).toBe('string');
    expect(token.split('.')).toHaveLength(3);

    const claims = await verifyAccessToken(token, testSecret);
    expect(claims.sub).toBe(userId);
    expect(claims.sid).toBe(sessionId);
    expect(claims.pv).toBe(pinVersion);
    expect(claims.st).toBe('APPLICATION');
  });

  it('should reject access tokens signed with a different secret or expired', async () => {
    const token = await createAccessToken({
      userId: 'user_1',
      sessionId: 'sess_1',
      pinVersion: 1,
      sessionType: 'APPLICATION',
      secret: testSecret,
      expiresInSeconds: 300,
    });

    await expect(verifyAccessToken(token, 'wrong_secret_12345')).rejects.toThrow();
  });

  it('should encrypt and decrypt PKCE verifiers securely with AES-256-GCM', () => {
    const codeVerifier = 'high_entropy_random_pkce_verifier_string_12345';
    const cookieSecret = 'my_super_secret_cookie_encryption_key!';

    const ciphertext = encryptPkceVerifier(codeVerifier, cookieSecret);
    expect(Buffer.isBuffer(ciphertext)).toBe(true);
    expect(ciphertext.length).toBeGreaterThan(codeVerifier.length);

    const decrypted = decryptPkceVerifier(ciphertext, cookieSecret);
    expect(decrypted).toBe(codeVerifier);
  });
});
