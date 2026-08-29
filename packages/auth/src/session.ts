/**
 * Session management, JWT access tokens, and PKCE ciphertext encryption (PRD §16.3).
 *
 * Implements:
 * - Refresh token generation (256-bit entropy) and SHA-256 hashing.
 * - Access token signing and verification with JWT claims (sub, sid, pv, st).
 * - Symmetric AES-256-GCM encryption for persisting PKCE verifiers securely.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import * as jose from 'jose';
import { Errors } from '@repo/utils';

export type SessionType = 'ONBOARDING' | 'APPLICATION';

export interface AccessTokenClaims {
  sub: string; // userId
  sid: string; // sessionId
  pv: number; // pinVersion snapshot
  st: SessionType; // session type
  iat?: number;
  exp?: number;
  iss?: string;
  aud?: string;
}

const JWT_ISSUER = 'demo-wallet-api';
const JWT_AUDIENCE = 'demo-wallet-client';

/**
 * Generate a 256-bit cryptographically secure random refresh token.
 */
export function generateRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Compute SHA-256 hash of a raw token for storage in `auth_sessions.token_hash`.
 */
export function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Creates and signs a short-lived JWT access token.
 *
 * Never includes PIN or balance claims.
 */
export async function createAccessToken(params: {
  userId: string;
  sessionId: string;
  pinVersion: number;
  sessionType: SessionType;
  secret: string;
  expiresInSeconds?: number;
}): Promise<string> {
  const secretKey = createHash('sha256').update(params.secret).digest();
  const ttl = params.expiresInSeconds ?? 900; // 15 min default

  const token = await new jose.SignJWT({
    sub: params.userId,
    sid: params.sessionId,
    pv: params.pinVersion,
    st: params.sessionType,
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt()
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setExpirationTime(`${ttl}s`)
    .sign(secretKey);

  return token;
}

/**
 * Verifies an access token JWT and returns its typed claims.
 */
export async function verifyAccessToken(
  token: string,
  secret: string,
): Promise<AccessTokenClaims> {
  try {
    const secretKey = createHash('sha256').update(secret).digest();
    const { payload } = await jose.jwtVerify(token, secretKey, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });

    if (
      typeof payload.sub !== 'string' ||
      typeof payload['sid'] !== 'string' ||
      typeof payload['pv'] !== 'number' ||
      typeof payload['st'] !== 'string'
    ) {
      throw Errors.unauthenticated('Malformed token claims.');
    }

    return {
      sub: payload.sub,
      sid: payload['sid'] as string,
      pv: payload['pv'] as number,
      st: payload['st'] as SessionType,
      iat: payload.iat,
      exp: payload.exp,
      iss: payload.iss,
      aud: typeof payload.aud === 'string' ? payload.aud : payload.aud?.[0],
    };
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AppError') throw err;
    throw Errors.unauthenticated('Invalid or expired access token.');
  }
}

/**
 * Derive a 256-bit AES key from secret string.
 */
function deriveKey(secret: string): Buffer {
  return createHash('sha256').update(secret).digest();
}

/**
 * Encrypts PKCE code verifier into AES-256-GCM ciphertext for database persistence.
 *
 * Payload format: `[IV (12 bytes)][AuthTag (16 bytes)][Ciphertext]`
 */
export function encryptPkceVerifier(verifier: string, secret: string): Buffer {
  const key = deriveKey(secret);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);

  const encrypted = Buffer.concat([cipher.update(verifier, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return Buffer.concat([iv, authTag, encrypted]);
}

/**
 * Decrypts AES-256-GCM ciphertext to retrieve the original PKCE code verifier.
 */
export function decryptPkceVerifier(ciphertextBuffer: Buffer | Uint8Array, secret: string): string {
  const key = deriveKey(secret);
  const buffer = Buffer.isBuffer(ciphertextBuffer) ? ciphertextBuffer : Buffer.from(ciphertextBuffer);

  if (buffer.length < 28) {
    throw Errors.internal('Malformed PKCE verifier ciphertext payload.');
  }

  const iv = buffer.subarray(0, 12);
  const authTag = buffer.subarray(12, 28);
  const encrypted = buffer.subarray(28);

  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}
