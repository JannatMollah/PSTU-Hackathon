import { describe, expect, it } from 'vitest';
import { prisma } from '@repo/database';
import { createFlowContext, consumeFlowContext } from '../auth/flow-context.service.js';

describe('Auth Flow Context Service', () => {
  it('should create and consume a flow context once, then reject replay', async () => {
    const state = 'test_state_' + Math.random().toString(36).slice(2);
    const nonce = 'test_nonce_' + Math.random().toString(36).slice(2);
    const pkceVerifier = 'test_pkce_verifier_high_entropy_12345';

    const created = await createFlowContext({
      purpose: 'LOGIN',
      state,
      nonce,
      pkceVerifier,
      returnPath: '/dashboard',
    });

    expect(created.id).toBeDefined();

    // First consumption: should succeed
    const consumed = await consumeFlowContext(state, nonce);
    expect(consumed.pkceVerifier).toBe(pkceVerifier);
    expect(consumed.returnPath).toBe('/dashboard');

    // Second consumption (replay attack): must fail
    await expect(consumeFlowContext(state, nonce)).rejects.toThrow(
      'Authentication flow state has already been consumed.',
    );

    // Clean up
    await prisma.authFlowContext.delete({ where: { id: created.id } }).catch(() => {});
  });

  it('should reject flow context with wrong nonce', async () => {
    const state = 'test_state_' + Math.random().toString(36).slice(2);
    const nonce = 'test_nonce_' + Math.random().toString(36).slice(2);
    const pkceVerifier = 'verifier_123';

    const created = await createFlowContext({
      purpose: 'LOGIN',
      state,
      nonce,
      pkceVerifier,
    });

    await expect(consumeFlowContext(state, 'wrong_nonce')).rejects.toThrow(
      'Invalid OIDC nonce claim in flow context.',
    );

    await prisma.authFlowContext.delete({ where: { id: created.id } }).catch(() => {});
  });
});
