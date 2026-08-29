import { describe, expect, it, beforeAll } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../app.js';
import { setOidcProvider, MockOidcProvider } from '@repo/auth';
import { prisma } from '@repo/database';

describe('Core Financial Domain API Integration (Part 3)', () => {
  const app = createApp();
  let mockProvider: MockOidcProvider;

  let userAToken: string;
  let userAEmail: string;

  let userBToken: string;
  let userBEmail: string;
  let userBId: string;

  const validPinA = '839201';
  const validPinB = '948203';

  beforeAll(async () => {
    mockProvider = new MockOidcProvider();
    setOidcProvider(mockProvider);

    const ts = Date.now();
    userAEmail = `fin_user_a_${ts}@example.com`;
    userBEmail = `fin_user_b_${ts}@example.com`;

    // ─── Onboard User A ──────────────────────────────────────────
    mockProvider.mockUser = {
      sub: `sub_a_${ts}`,
      email: userAEmail,
      email_verified: true,
      name: 'User A',
    };

    const startARes = await request(app)
      .get('/api/v1/auth/google/start')
      .set('Accept', 'application/json');
    const stateA = startARes.body.data.state;

    const cbARes = await request(app)
      .get('/api/v1/auth/google/callback')
      .query({ code: 'mock_code', state: stateA })
      .set('Accept', 'application/json');

    const tokenAOnboarding = cbARes.body.data.accessToken;
    const cookiesA = cbARes.headers['set-cookie'] as unknown as string[];
    const refreshCookieA = cookiesA.find((c) => c.startsWith('refreshToken='));
    const rawRefreshA = refreshCookieA?.split(';')[0]?.split('=')[1];

    await request(app)
      .post('/api/v1/security/pin/setup')
      .set('Authorization', `Bearer ${tokenAOnboarding}`)
      .set('Idempotency-Key', randomUUID())
      .send({ pin: validPinA, confirmPin: validPinA });

    const refreshARes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `refreshToken=${rawRefreshA}`);
    userAToken = refreshARes.body.data.accessToken;

    // ─── Onboard User B ──────────────────────────────────────────
    mockProvider.mockUser = {
      sub: `sub_b_${ts}`,
      email: userBEmail,
      email_verified: true,
      name: 'User B',
    };

    const startBRes = await request(app)
      .get('/api/v1/auth/google/start')
      .set('Accept', 'application/json');
    const stateB = startBRes.body.data.state;

    const cbBRes = await request(app)
      .get('/api/v1/auth/google/callback')
      .query({ code: 'mock_code', state: stateB })
      .set('Accept', 'application/json');

    userBId = cbBRes.body.data.user.id;
    const tokenBOnboarding = cbBRes.body.data.accessToken;
    const cookiesB = cbBRes.headers['set-cookie'] as unknown as string[];
    const refreshCookieB = cookiesB.find((c) => c.startsWith('refreshToken='));
    const rawRefreshB = refreshCookieB?.split(';')[0]?.split('=')[1];

    await request(app)
      .post('/api/v1/security/pin/setup')
      .set('Authorization', `Bearer ${tokenBOnboarding}`)
      .set('Idempotency-Key', randomUUID())
      .send({ pin: validPinB, confirmPin: validPinB });

    const refreshBRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `refreshToken=${rawRefreshB}`);
    userBToken = refreshBRes.body.data.accessToken;
  });

  it('1. GET /api/v1/wallet/balance should return initial demo balance of 10,000,000 poisha (৳100,000)', async () => {
    const resA = await request(app)
      .get('/api/v1/wallet/balance')
      .set('Authorization', `Bearer ${userAToken}`);

    expect(resA.status).toBe(200);
    expect(resA.body.data.availableBalancePoisha).toBe('10000000');
    expect(resA.body.data.availableBalanceDisplay).toBe('100000.00');
    expect(resA.body.data.currency).toBe('BDT');

    const resB = await request(app)
      .get('/api/v1/wallet/balance')
      .set('Authorization', `Bearer ${userBToken}`);

    expect(resB.status).toBe(200);
    expect(resB.body.data.availableBalancePoisha).toBe('10000000');
  });

  it('2. GET /api/v1/users/search should find active users by email prefix', async () => {
    const res = await request(app)
      .get('/api/v1/users/search')
      .query({ email: userBEmail.slice(0, 10) })
      .set('Authorization', `Bearer ${userAToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    const found = (res.body.data as Array<{ id: string; email: string; balance?: unknown }>).find((u) => u.email === userBEmail);
    expect(found).toBeDefined();
    expect(found!.id).toBe(userBId);
    expect(found!.balance).toBeUndefined(); // never leak balance

    // Search non-existent
    const noMatchRes = await request(app)
      .get('/api/v1/users/search')
      .query({ email: 'nonexistent_user_999@example.com' })
      .set('Authorization', `Bearer ${userAToken}`);

    expect(noMatchRes.status).toBe(200);
    expect(noMatchRes.body.data).toEqual([]);
  });

  it('3. POST /api/v1/transfers should execute atomic transfer, update balances, and handle idempotency', async () => {
    const idempotencyKey = randomUUID();

    // ─── Happy Path: User A sends 500,000 poisha (৳5,000) to User B ──────
    const transferRes = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({
        recipientEmail: userBEmail,
        amount: '500000',
        note: 'Project contribution',
      });

    expect(transferRes.status).toBe(201);
    expect(transferRes.body.data.reference).toMatch(/^TXN-[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(transferRes.body.data.status).toBe('COMPLETED');
    expect(transferRes.body.data.direction).toBe('OUTGOING');
    expect(transferRes.body.data.amountPoisha).toBe('500000');
    expect(transferRes.body.data.senderBalancePoisha).toBe('9500000');

    const txnId = transferRes.body.data.transactionId;

    // Verify User A balance is now 9,500,000
    const balARes = await request(app)
      .get('/api/v1/wallet/balance')
      .set('Authorization', `Bearer ${userAToken}`);
    expect(balARes.body.data.availableBalancePoisha).toBe('9500000');

    // Verify User B balance is now 10,500,000
    const balBRes = await request(app)
      .get('/api/v1/wallet/balance')
      .set('Authorization', `Bearer ${userBToken}`);
    expect(balBRes.body.data.availableBalancePoisha).toBe('10500000');

    // Verify double-entry ledger lines exist in DB
    const entries = await prisma.ledgerEntry.findMany({
      where: { financialTransactionId: txnId },
    });
    expect(entries.length).toBe(2);
    const debit = entries.find((e) => e.side === 'DEBIT');
    const credit = entries.find((e) => e.side === 'CREDIT');
    expect(debit?.amountPoisha).toBe(500000n);
    expect(credit?.amountPoisha).toBe(500000n);

    // ─── Idempotency Replay ───────────────────────────────────────────
    const replayRes = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({
        recipientEmail: userBEmail,
        amount: '500000',
        note: 'Project contribution',
      });

    expect(replayRes.status).toBe(201);
    expect(replayRes.body.data.transactionId).toBe(txnId);
    expect(replayRes.body.data.senderBalancePoisha).toBe('9500000');

    // Verify no extra money was deducted
    const balAAfterReplay = await request(app)
      .get('/api/v1/wallet/balance')
      .set('Authorization', `Bearer ${userAToken}`);
    expect(balAAfterReplay.body.data.availableBalancePoisha).toBe('9500000');

    // ─── Idempotency Conflict (same key, different amount) ────────────
    const conflictRes = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({
        recipientEmail: userBEmail,
        amount: '600000',
        note: 'Different amount',
      });

    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error.code).toBe('IDEMPOTENCY_CONFLICT');

    // ─── Insufficient Funds ───────────────────────────────────────────
    const brokeRes = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        recipientEmail: userBEmail,
        amount: '10000000', // has only 9,500,000
        note: 'Too much money',
      });

    expect(brokeRes.status).toBe(422);
    expect(brokeRes.body.error.code).toBe('INSUFFICIENT_FUNDS');

    // ─── Self-transfer rejected ───────────────────────────────────────
    const selfRes = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        recipientEmail: userAEmail,
        amount: '1000',
      });

    expect(selfRes.status).toBe(422);
    expect(selfRes.body.error.code).toBe('SELF_TRANSFER');
  });

  it('4. Concurrent transfers should not deadlock and strictly preserve global balances', async () => {
    // A sends 10,000 to B and B sends 10,000 to A simultaneously
    const reqAtoB = request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        recipientEmail: userBEmail,
        amount: '10000',
        note: 'Concurrent A -> B',
      });

    const reqBtoA = request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${userBToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        recipientEmail: userAEmail,
        amount: '10000',
        note: 'Concurrent B -> A',
      });

    const [resA, resB] = await Promise.all([reqAtoB, reqBtoA]);

    expect(resA.status).toBe(201);
    expect(resB.status).toBe(201);

    // Verify balances
    const balARes = await request(app)
      .get('/api/v1/wallet/balance')
      .set('Authorization', `Bearer ${userAToken}`);
    const balBRes = await request(app)
      .get('/api/v1/wallet/balance')
      .set('Authorization', `Bearer ${userBToken}`);

    // Since they exchanged equal amounts, balances should be unchanged (9,500,000 and 10,500,000)
    expect(balARes.body.data.availableBalancePoisha).toBe('9500000');
    expect(balBRes.body.data.availableBalancePoisha).toBe('10500000');
  });

  it('5. Money Request lifecycle: Create -> List -> Accept with PIN verification -> Settle payment', async () => {
    // ─── 1. User B requests 200,000 poisha from User A ───────────────
    const createReqRes = await request(app)
      .post('/api/v1/money-requests')
      .set('Authorization', `Bearer ${userBToken}`)
      .send({
        recipientEmail: userAEmail,
        amount: '200000',
        note: 'Dinner split',
      });

    expect(createReqRes.status).toBe(201);
    expect(createReqRes.body.data.reference).toMatch(/^REQ-[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(createReqRes.body.data.status).toBe('PENDING');
    expect(createReqRes.body.data.amountPoisha).toBe('200000');

    const requestId = createReqRes.body.data.id;

    // ─── 2. User A lists incoming money requests ─────────────────────
    const listIncomingRes = await request(app)
      .get('/api/v1/money-requests')
      .query({ direction: 'RECEIVED', status: 'PENDING' })
      .set('Authorization', `Bearer ${userAToken}`);

    expect(listIncomingRes.status).toBe(200);
    const foundReq = (listIncomingRes.body.data.items as Array<{ id: string }>).find((r) => r.id === requestId);
    expect(foundReq).toBeDefined();

    // ─── 3. User A gets single request detail ─────────────────────────
    const getReqRes = await request(app)
      .get(`/api/v1/money-requests/${requestId}`)
      .set('Authorization', `Bearer ${userAToken}`);

    expect(getReqRes.status).toBe(200);
    expect(getReqRes.body.data.id).toBe(requestId);
    expect(getReqRes.body.data.status).toBe('PENDING');

    // ─── 4. User A tries to accept with wrong PIN ─────────────────────
    const wrongPinRes = await request(app)
      .post(`/api/v1/money-requests/${requestId}/accept`)
      .set('Authorization', `Bearer ${userAToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ pin: '000000' });

    expect(wrongPinRes.status).toBe(422);
    expect(wrongPinRes.body.error.code).toBe('INVALID_PIN');

    // Check request is still PENDING
    const checkStillPending = await request(app)
      .get(`/api/v1/money-requests/${requestId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(checkStillPending.body.data.status).toBe('PENDING');

    // ─── 5. User A accepts with correct PIN ───────────────────────────
    const acceptRes = await request(app)
      .post(`/api/v1/money-requests/${requestId}/accept`)
      .set('Authorization', `Bearer ${userAToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ pin: validPinA });

    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.moneyRequestStatus).toBe('ACCEPTED');
    expect(acceptRes.body.data.amountPoisha).toBe('200000');
    expect(acceptRes.body.data.senderBalancePoisha).toBe('9300000'); // 9,500,000 - 200,000

    // Check User B balance increased to 10,700,000
    const balBRes = await request(app)
      .get('/api/v1/wallet/balance')
      .set('Authorization', `Bearer ${userBToken}`);
    expect(balBRes.body.data.availableBalancePoisha).toBe('10700000');

    // ─── 6. Second accept attempt returns 409 STATE_CONFLICT ─────────
    const doubleAcceptRes = await request(app)
      .post(`/api/v1/money-requests/${requestId}/accept`)
      .set('Authorization', `Bearer ${userAToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ pin: validPinA });

    expect(doubleAcceptRes.status).toBe(409);
    expect(doubleAcceptRes.body.error.code).toBe('STATE_CONFLICT');
  });

  it('6. Money Request decline and cancel operations', async () => {
    // ─── Decline Flow ────────────────────────────────────────────────
    const req1Res = await request(app)
      .post('/api/v1/money-requests')
      .set('Authorization', `Bearer ${userBToken}`)
      .send({
        recipientEmail: userAEmail,
        amount: '50000',
        note: 'Decline me',
      });
    const req1Id = req1Res.body.data.id;

    const declineRes = await request(app)
      .post(`/api/v1/money-requests/${req1Id}/decline`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ reason: 'Not my expense' });

    expect(declineRes.status).toBe(200);
    expect(declineRes.body.data.status).toBe('DECLINED');

    // ─── Cancel Flow ─────────────────────────────────────────────────
    const req2Res = await request(app)
      .post('/api/v1/money-requests')
      .set('Authorization', `Bearer ${userBToken}`)
      .send({
        recipientEmail: userAEmail,
        amount: '75000',
        note: 'Cancel me',
      });
    const req2Id = req2Res.body.data.id;

    // User A cannot cancel B's request
    const unauthorizedCancelRes = await request(app)
      .post(`/api/v1/money-requests/${req2Id}/cancel`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(unauthorizedCancelRes.status).toBe(403);

    // User B cancels own request
    const cancelRes = await request(app)
      .post(`/api/v1/money-requests/${req2Id}/cancel`)
      .set('Authorization', `Bearer ${userBToken}`);

    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe('CANCELLED');
  });

  it('7. GET /api/v1/transactions should return cursor-paginated history and details', async () => {
    const listRes = await request(app)
      .get('/api/v1/transactions')
      .query({ limit: 10 })
      .set('Authorization', `Bearer ${userAToken}`);

    expect(listRes.status).toBe(200);
    expect(Array.isArray(listRes.body.data.items)).toBe(true);
    expect(listRes.body.data.items.length).toBeGreaterThan(0);

    const firstTxn = listRes.body.data.items[0];
    expect(firstTxn.transactionId).toBeDefined();
    expect(firstTxn.reference).toMatch(/^TXN-/);
    expect(['INCOMING', 'OUTGOING']).toContain(firstTxn.direction);

    // GET /api/v1/transactions/:transactionId
    const detailRes = await request(app)
      .get(`/api/v1/transactions/${firstTxn.transactionId}`)
      .set('Authorization', `Bearer ${userAToken}`);

    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.transactionId).toBe(firstTxn.transactionId);
    expect(detailRes.body.data.entries.length).toBe(2);
    const entries = detailRes.body.data.entries as Array<{ side: string }>;
    expect(entries.some((e) => e.side === 'DEBIT')).toBe(true);
    expect(entries.some((e) => e.side === 'CREDIT')).toBe(true);
  });
});
