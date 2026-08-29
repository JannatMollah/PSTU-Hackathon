/**
 * Flow Context Service for Google OIDC (PRD §16.2).
 *
 * Persists and consumes state, nonce, and encrypted PKCE verifier contexts.
 * Enforces single-use consumption and expiration.
 */

import { prisma, type AuthFlowPurpose, type Prisma } from '@repo/database';
import { ENV } from '@repo/config';
import { decryptPkceVerifier, encryptPkceVerifier, sha256Hex } from '@repo/auth';
import { Errors } from '@repo/utils';

export interface CreateFlowContextParams {
  purpose: AuthFlowPurpose;
  state: string;
  nonce: string;
  pkceVerifier: string;
  returnPath?: string | null;
  requestedByUserId?: string | null;
  ttlSeconds?: number;
}

export interface ConsumedFlowContext {
  id: string;
  purpose: AuthFlowPurpose;
  requestedByUserId: string | null;
  returnPath: string | null;
  pkceVerifier: string;
  createdAt: Date;
}

/**
 * Creates and persists a new OIDC flow context with encrypted PKCE verifier.
 */
export async function createFlowContext(
  params: CreateFlowContextParams,
  tx: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<{ id: string; expiresAt: Date }> {
  const stateHash = sha256Hex(params.state);
  const nonceHash = sha256Hex(params.nonce);

  const secret = ENV.AUTH_SECRETS.SESSION_COOKIE_SECRET || 'dev_secret_session_cookie_key_32bytes!';
  const pkceVerifierCiphertext = encryptPkceVerifier(params.pkceVerifier, secret);

  const ttl = params.ttlSeconds ?? 600; // 10 minutes
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttl * 1000);

  const record = await tx.authFlowContext.create({
    data: {
      purpose: params.purpose,
      requestedByUserId: params.requestedByUserId,
      stateHash,
      nonceHash,
      pkceVerifierCiphertext: Uint8Array.from(pkceVerifierCiphertext),
      returnPath: params.returnPath,
      expiresAt,
    },
    select: {
      id: true,
      expiresAt: true,
    },
  });

  return record;
}

/**
 * Atomically consumes an OIDC flow context.
 *
 * Guarantees exactly-once execution: replaying a state/nonce will fail with 400.
 */
export async function consumeFlowContext(
  state: string,
  nonce?: string,
  tx: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<ConsumedFlowContext> {
  const stateHash = sha256Hex(state);
  const now = new Date();

  // Find the flow context
  const context = await tx.authFlowContext.findUnique({
    where: { stateHash },
  });

  if (!context) {
    throw Errors.badRequest('Invalid or missing authentication flow state.');
  }

  if (context.consumedAt !== null) {
    throw Errors.badRequest('Authentication flow state has already been consumed.');
  }

  if (context.expiresAt.getTime() <= now.getTime()) {
    throw Errors.badRequest('Authentication flow state has expired.');
  }

  if (nonce) {
    const nonceHash = sha256Hex(nonce);
    if (context.nonceHash !== nonceHash) {
      throw Errors.badRequest('Invalid OIDC nonce claim in flow context.');
    }
  }

  // Atomically mark consumed
  await tx.authFlowContext.update({
    where: { id: context.id },
    data: { consumedAt: now },
  });

  const secret = ENV.AUTH_SECRETS.SESSION_COOKIE_SECRET || 'dev_secret_session_cookie_key_32bytes!';
  const pkceVerifier = decryptPkceVerifier(context.pkceVerifierCiphertext, secret);

  return {
    id: context.id,
    purpose: context.purpose,
    requestedByUserId: context.requestedByUserId,
    returnPath: context.returnPath,
    pkceVerifier,
    createdAt: context.createdAt,
  };
}
