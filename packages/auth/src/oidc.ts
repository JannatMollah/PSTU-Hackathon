/**
 * Google OpenID Connect (OIDC) helper module (PRD §16.2).
 *
 * Implements Authorization Code flow with PKCE, state, nonce, ID token verification,
 * and an abstract provider interface for seamless testing.
 */

import { createHash, randomBytes } from 'node:crypto';
import * as jose from 'jose';
import { Errors } from '@repo/utils';

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
}

export interface GoogleIdTokenClaims {
  sub: string;
  email: string;
  email_verified: boolean;
  name: string;
  picture?: string;
  nonce?: string;
  iss: string;
  aud: string;
  exp: number;
  iat: number;
}

export interface GoogleTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  id_token: string;
  scope?: string;
}

export interface OidcProvider {
  exchangeCode(params: {
    code: string;
    codeVerifier: string;
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  }): Promise<GoogleTokenResponse>;

  verifyIdToken(params: {
    idToken: string;
    clientId: string;
    expectedNonce?: string;
  }): Promise<GoogleIdTokenClaims>;
}

/** Compute lowercase 64-char hex SHA-256 hash */
export function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

/** Convert a buffer to a URL-safe Base64 string without padding. */
export function base64UrlEncode(buffer: Buffer): string {
  return buffer.toString('base64url');
}

/** Generate a 128-bit cryptographically secure random base64url string. */
export function generateRandomString(bytes = 32): string {
  return base64UrlEncode(randomBytes(bytes));
}

/** Generate a PKCE verifier and S256 code challenge. */
export function generatePkce(): PkcePair {
  const codeVerifier = generateRandomString(32); // 256 bits of entropy
  const hash = createHash('sha256').update(codeVerifier).digest();
  const codeChallenge = base64UrlEncode(hash);
  return { codeVerifier, codeChallenge };
}

/** Generate OIDC state string (128-bit+ random). */
export function generateState(): string {
  return generateRandomString(32);
}

/** Generate OIDC nonce string (128-bit+ random). */
export function generateNonce(): string {
  return generateRandomString(32);
}

/**
 * Constructs the Google OAuth 2.0 authorization URL.
 */
export function generateAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
  codeChallenge: string;
  scope?: string;
}): string {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', params.scope ?? 'openid email profile');
  url.searchParams.set('state', params.state);
  url.searchParams.set('nonce', params.nonce);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('prompt', 'select_account');

  return url.toString();
}

/** Google JWKS remote key set for ID token signature validation. */
const GOOGLE_JWKS = jose.createRemoteJWKSet(
  new URL('https://www.googleapis.com/oauth2/v3/certs'),
);

/**
 * Default live Google OIDC provider.
 */
export class GoogleOidcProvider implements OidcProvider {
  async exchangeCode(params: {
    code: string;
    codeVerifier: string;
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  }): Promise<GoogleTokenResponse> {
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: params.clientId,
        client_secret: params.clientSecret,
        code: params.code,
        code_verifier: params.codeVerifier,
        grant_type: 'authorization_code',
        redirect_uri: params.redirectUri,
      }),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      throw Errors.badRequest(`Google token exchange failed: ${errBody}`);
    }

    return (await response.json()) as GoogleTokenResponse;
  }

  async verifyIdToken(params: {
    idToken: string;
    clientId: string;
    expectedNonce?: string;
  }): Promise<GoogleIdTokenClaims> {
    try {
      const { payload } = await jose.jwtVerify(params.idToken, GOOGLE_JWKS, {
        issuer: ['https://accounts.google.com', 'accounts.google.com'],
        audience: params.clientId,
      });

      const claims = payload as unknown as GoogleIdTokenClaims;

      if (!claims.email_verified) {
        throw Errors.unauthenticated('Google account email is not verified.');
      }

      if (params.expectedNonce && claims.nonce !== params.expectedNonce) {
        throw Errors.badRequest('Invalid OIDC nonce claim.');
      }

      return claims;
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AppError') throw err;
      throw Errors.unauthenticated(`Invalid ID token: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

/** Mock provider for unit and integration testing without network calls. */
export class MockOidcProvider implements OidcProvider {
  public mockUser: Partial<GoogleIdTokenClaims> = {
    sub: 'google-test-sub-12345',
    email: 'testuser@example.com',
    email_verified: true,
    name: 'Test User',
    picture: 'https://example.com/avatar.png',
  };

  async exchangeCode(_params: {
    code: string;
    codeVerifier: string;
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  }): Promise<GoogleTokenResponse> {
    return {
      access_token: 'mock_google_access_token',
      token_type: 'Bearer',
      expires_in: 3600,
      id_token: 'mock_google_id_token',
    };
  }

  async verifyIdToken(params: {
    idToken: string;
    clientId: string;
    expectedNonce?: string;
  }): Promise<GoogleIdTokenClaims> {
    if (this.mockUser.email_verified === false) {
      throw Errors.unauthenticated('Google account email is not verified.');
    }

    return {
      sub: this.mockUser.sub ?? 'google-test-sub-12345',
      email: this.mockUser.email ?? 'testuser@example.com',
      email_verified: this.mockUser.email_verified ?? true,
      name: this.mockUser.name ?? 'Test User',
      picture: this.mockUser.picture,
      nonce: params.expectedNonce,
      iss: 'https://accounts.google.com',
      aud: params.clientId,
      exp: Math.floor(Date.now() / 1000) + 3600,
      iat: Math.floor(Date.now() / 1000),
    };
  }
}

/** Singleton provider reference, switchable for testing. */
let activeProvider: OidcProvider = new GoogleOidcProvider();

export function setOidcProvider(provider: OidcProvider): void {
  activeProvider = provider;
}

export function getOidcProvider(): OidcProvider {
  return activeProvider;
}
