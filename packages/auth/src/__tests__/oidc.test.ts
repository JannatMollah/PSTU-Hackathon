import { describe, expect, it } from 'vitest';
import {
  generatePkce,
  generateState,
  generateNonce,
  generateAuthUrl,
  sha256Hex,
  MockOidcProvider,
} from '../oidc.js';

describe('Google OIDC Helper', () => {
  it('should generate valid PKCE pair with S256 code challenge', () => {
    const { codeVerifier, codeChallenge } = generatePkce();

    expect(codeVerifier).toBeDefined();
    expect(codeChallenge).toBeDefined();
    expect(codeVerifier).not.toBe(codeChallenge);

    // Assert S256 relationship
    const manualHash = Buffer.from(
      new Uint8Array(
        require('node:crypto').createHash('sha256').update(codeVerifier).digest(),
      ),
    ).toString('base64url');

    expect(codeChallenge).toBe(manualHash);
  });

  it('should generate high entropy state and nonce', () => {
    const state = generateState();
    const nonce = generateNonce();

    expect(state).toHaveLength(43);
    expect(nonce).toHaveLength(43);
    expect(state).not.toBe(nonce);
  });

  it('should construct valid Google authorization URL', () => {
    const url = generateAuthUrl({
      clientId: 'google_client_123',
      redirectUri: 'http://localhost:4000/api/v1/auth/google/callback',
      state: 'test_state',
      nonce: 'test_nonce',
      codeChallenge: 'test_challenge',
    });

    const parsed = new URL(url);
    expect(parsed.origin).toBe('https://accounts.google.com');
    expect(parsed.pathname).toBe('/o/oauth2/v2/auth');
    expect(parsed.searchParams.get('client_id')).toBe('google_client_123');
    expect(parsed.searchParams.get('response_type')).toBe('code');
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
    expect(parsed.searchParams.get('state')).toBe('test_state');
    expect(parsed.searchParams.get('nonce')).toBe('test_nonce');
  });

  it('should compute lowercase 64-char hex sha256', () => {
    const hash = sha256Hex('hello world');
    expect(hash).toHaveLength(64);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('mock OIDC provider should exchange code and verify ID token', async () => {
    const mock = new MockOidcProvider();
    const tokenRes = await mock.exchangeCode({
      code: 'test_code',
      codeVerifier: 'test_verifier',
      clientId: 'client_id',
      clientSecret: 'client_secret',
      redirectUri: 'http://localhost/callback',
    });

    expect(tokenRes.id_token).toBe('mock_google_id_token');

    const claims = await mock.verifyIdToken({
      idToken: tokenRes.id_token,
      clientId: 'client_id',
      expectedNonce: 'test_nonce',
    });

    expect(claims.email).toBe('testuser@example.com');
    expect(claims.email_verified).toBe(true);
    expect(claims.nonce).toBe('test_nonce');
  });
});
