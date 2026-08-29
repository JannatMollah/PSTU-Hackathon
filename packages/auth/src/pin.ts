/**
 * Argon2id transaction PIN hashing and constant-time verification (PRD §16.4).
 *
 * Requirements:
 * - Argon2id memory-hard hashing.
 * - Unique per-user random 16-byte salt.
 * - Server-side pepper appended to the PIN prior to hashing.
 * - Constant-time comparison to prevent timing attacks.
 * - Plaintext PIN redaction helpers for audit logs and error frames.
 */

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { argon2id } from 'hash-wasm';
import { validatePinPolicy } from './pin-policy.js';
import { Errors } from '@repo/utils';

export interface Argon2Params {
  iterations: number;
  memorySize: number; // in KB
  parallelism: number;
  hashLength: number;
}

export const DEFAULT_ARGON2_PARAMS: Argon2Params = {
  iterations: 3,
  memorySize: 65536, // 64 MB
  parallelism: 4,
  hashLength: 32,
};

/**
 * Parses an Argon2id PHC string, e.g.:
 * `$argon2id$v=19$m=65536,t=3,p=4$<salt_b64>$<hash_b64>`
 */
function parseArgon2Phc(phcString: string) {
  const parts = phcString.split('$');
  // Expected format: ['', 'argon2id', 'v=19', 'm=65536,t=3,p=4', '<salt_b64>', '<hash_b64>']
  if (parts.length < 6 || parts[1] !== 'argon2id') {
    throw new Error('Invalid or unsupported Argon2 PHC string format.');
  }

  const paramPart = parts[3];
  if (!paramPart) {
    throw new Error('Missing Argon2 parameters.');
  }

  const paramParts = paramPart.split(',');
  let memorySize = DEFAULT_ARGON2_PARAMS.memorySize;
  let iterations = DEFAULT_ARGON2_PARAMS.iterations;
  let parallelism = DEFAULT_ARGON2_PARAMS.parallelism;

  for (const part of paramParts) {
    const [k, v] = part.split('=');
    if (v !== undefined) {
      if (k === 'm') memorySize = parseInt(v, 10);
      if (k === 't') iterations = parseInt(v, 10);
      if (k === 'p') parallelism = parseInt(v, 10);
    }
  }

  const saltB64 = parts[4];
  const rawHashB64 = parts[5];
  if (!saltB64 || !rawHashB64) {
    throw new Error('Missing salt or hash in Argon2 PHC string.');
  }

  const salt = Buffer.from(saltB64, 'base64');
  const expectedHash = Buffer.from(rawHashB64, 'base64');

  return {
    iterations,
    memorySize,
    parallelism,
    salt,
    expectedHash,
  };
}

/**
 * Hashes a 6-digit PIN using Argon2id with unique salt and server pepper.
 *
 * @param pin 6-digit PIN string
 * @param pepper Server-side secret pepper string
 * @param customParams Optional custom Argon2 parameters (e.g. for faster unit tests)
 * @returns PHC-formatted Argon2id hash string
 */
export async function hashPin(
  pin: string,
  pepper: string,
  customParams?: Partial<Argon2Params>,
): Promise<string> {
  const validation = validatePinPolicy(pin);
  if (!validation.valid) {
    throw Errors.validation(validation.error ?? 'Invalid PIN policy.');
  }

  const params: Argon2Params = {
    ...DEFAULT_ARGON2_PARAMS,
    ...customParams,
  };

  const salt = randomBytes(16);
  const password = `${pin}${pepper}`;

  const phcHash = await argon2id({
    password,
    salt,
    parallelism: params.parallelism,
    iterations: params.iterations,
    memorySize: params.memorySize,
    hashLength: params.hashLength,
    outputType: 'encoded',
  });

  return phcHash;
}

/**
 * Verifies a PIN against a stored Argon2id PHC hash using constant-time comparison.
 *
 * @param pin Plaintext PIN entered by the user
 * @param phcHash Stored Argon2id PHC hash string from the database
 * @param pepper Server-side secret pepper string
 * @returns true if valid, false otherwise
 */
export async function verifyPin(
  pin: string,
  phcHash: string,
  pepper: string,
): Promise<boolean> {
  if (!pin || !phcHash || typeof pin !== 'string' || typeof phcHash !== 'string') {
    return false;
  }

  try {
    const { iterations, memorySize, parallelism, salt, expectedHash } = parseArgon2Phc(phcHash);
    const password = `${pin}${pepper}`;

    // Compute raw binary hash with extracted parameters and salt
    const computedHex = await argon2id({
      password,
      salt,
      parallelism,
      iterations,
      memorySize,
      hashLength: expectedHash.length,
      outputType: 'hex',
    });

    const computedBuffer = Buffer.from(computedHex, 'hex');

    if (computedBuffer.length !== expectedHash.length) {
      return false;
    }

    return timingSafeEqual(computedBuffer, expectedHash);
  } catch {
    return false;
  }
}

/** Sensitive keys to redact from logs and telemetry. */
const SENSITIVE_KEYS = new Set([
  'pin',
  'confirmpin',
  'currentpin',
  'newpin',
  'pinhash',
  'pepper',
  'password',
  'refreshtoken',
  'accesstoken',
  'cookie',
  'authorization',
  'pkce_verifier_ciphertext',
]);

/**
 * Recursively redacts sensitive PIN and secret keys from objects for logging.
 */
export function redactSensitiveData<T>(data: T): T {
  if (data === null || data === undefined) return data;
  if (typeof data !== 'object') return data;

  if (Array.isArray(data)) {
    return data.map((item) => redactSensitiveData(item)) as unknown as T;
  }

  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    const normalizedKey = key.toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (SENSITIVE_KEYS.has(normalizedKey)) {
      result[key] = '[REDACTED]';
    } else if (typeof value === 'object' && value !== null) {
      result[key] = redactSensitiveData(value);
    } else {
      result[key] = value;
    }
  }

  return result as T;
}
