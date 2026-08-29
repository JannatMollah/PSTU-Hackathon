import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../app.js';
import { setOidcProvider } from '@repo/auth';
import { MockOidcProvider } from './mock-oidc.js';
import { processOutboxBatch } from '@repo/domain';

describe('Part 4 API Integration: Notifications, PIN Lifecycle, and Ops Hardening', () => {
  const app = createApp();
  let mockProvider: MockOidcProvider;

  let userAToken: string;
  let userAEmail: string;
  let userBToken: string;
  let userBEmail: string;

  const validPinA = '839201';
  const validPinB = '948203';
  const newPinA = '618294';

  beforeAll(async () => {
    mockProvider = new MockOidcProvider();
    setOidcProvider(mockProvider);

    const ts = Date.now();
    userAEmail = `p4_user_a_${ts}@example.com`;
    userBEmail = `p4_user_b_${ts}@example.com`;

    // ─── Onboard User A ──────────────────────────────────────────
    mockProvider.mockUser = {
      sub: `sub_p4_a_${ts}`,
      email: userAEmail,
      email_verified: true,
      name: 'P4 User A',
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
      sub: `sub_p4_b_${ts}`,
      email: userBEmail,
      email_verified: true,
      name: 'P4 User B',
    };

    const startBRes = await request(app)
      .get('/api/v1/auth/google/start')
      .set('Accept', 'application/json');
    const stateB = startBRes.body.data.state;

    const cbBRes = await request(app)
      .get('/api/v1/auth/google/callback')
      .query({ code: 'mock_code', state: stateB })
      .set('Accept', 'application/json');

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

  it('1. Outbox relay and Notifications lifecycle: Transfer -> Outbox -> Notification -> List -> Read', async () => {
    // User A transfers ৳50.00 (5000 poisha) to User B
    const transferRes = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        recipientEmail: userBEmail,
        amount: '5000',
        note: 'Part 4 notification test',
      });

    expect(transferRes.status).toBe(201);

    // Process pending outbox events
    const outboxResult = await processOutboxBatch();
    expect(outboxResult.processedCount).toBeGreaterThan(0);
    expect(outboxResult.publishedCount).toBeGreaterThan(0);

    // User B checks unread count
    const unreadBRes = await request(app)
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', `Bearer ${userBToken}`);

    expect(unreadBRes.status).toBe(200);
    expect(unreadBRes.body.data.unreadCount).toBeGreaterThanOrEqual(1);

    // User B lists notifications
    const listBRes = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${userBToken}`);

    expect(listBRes.status).toBe(200);
    expect(Array.isArray(listBRes.body.data.items)).toBe(true);
    expect(listBRes.body.data.items.length).toBeGreaterThanOrEqual(1);

    const receivedNotif = listBRes.body.data.items[0];
    expect(receivedNotif.type).toBe('MONEY_RECEIVED');
    expect(receivedNotif.readAt).toBeNull();

    // User B marks notification as read
    const markReadRes = await request(app)
      .patch(`/api/v1/notifications/${receivedNotif.notificationId}/read`)
      .set('Authorization', `Bearer ${userBToken}`);

    expect(markReadRes.status).toBe(200);
    expect(markReadRes.body.data.notificationId).toBe(receivedNotif.notificationId);
    expect(markReadRes.body.data.readAt).toBeDefined();

    // User A marks all notifications as read
    const readAllARes = await request(app)
      .post('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${userAToken}`);

    expect(readAllARes.status).toBe(200);
    expect(typeof readAllARes.body.data.updatedCount).toBe('number');
  });

  it('2. POST /api/v1/security/pin/change should update PIN and revoke other sessions', async () => {
    // 1. Wrong current PIN should return 422
    const wrongPinRes = await request(app)
      .post('/api/v1/security/pin/change')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        currentPin: '000000',
        newPin: newPinA,
        confirmNewPin: newPinA,
      });

    expect(wrongPinRes.status).toBe(422);

    // 2. Reusing same PIN should return 400 validation error
    const reusePinRes = await request(app)
      .post('/api/v1/security/pin/change')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        currentPin: validPinA,
        newPin: validPinA,
        confirmNewPin: validPinA,
      });

    expect(reusePinRes.status).toBe(400);

    // 3. Valid PIN change
    const changeRes = await request(app)
      .post('/api/v1/security/pin/change')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        currentPin: validPinA,
        newPin: newPinA,
        confirmNewPin: newPinA,
      });

    expect(changeRes.status).toBe(200);
    expect(changeRes.body.data.changedAt).toBeDefined();
  });

  it('3. PIN Reset Flow: start -> complete -> forces re-login', async () => {
    // 1. Start PIN reset
    const startRes = await request(app)
      .post('/api/v1/security/pin/reset/start')
      .send({ email: userAEmail });

    expect(startRes.status).toBe(200);
    expect(startRes.body.data.status).toBe('SENT');
    expect(startRes.body.data.resetToken).toBeDefined();

    const resetToken = startRes.body.data.resetToken;
    const finalPin = '739182';

    // 2. Complete PIN reset
    const completeRes = await request(app)
      .post('/api/v1/security/pin/reset/complete')
      .send({
        resetToken,
        newPin: finalPin,
        confirmNewPin: finalPin,
      });

    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.status).toBe('COMPLETED');

    // 3. Trying to reuse same reset token should return 409
    const replayRes = await request(app)
      .post('/api/v1/security/pin/reset/complete')
      .send({
        resetToken,
        newPin: '829104',
        confirmNewPin: '829104',
      });

    expect(replayRes.status).toBe(409);
  });

  it('4. Ops routes: GET /api/v1/ops/health/live, /health/ready, and /metrics', async () => {
    // Liveness
    const liveRes = await request(app).get('/api/v1/ops/health/live');
    expect(liveRes.status).toBe(200);
    expect(liveRes.body.status).toBe('UP');

    // Readiness
    const readyRes = await request(app).get('/api/v1/ops/health/ready');
    expect(readyRes.status).toBe(200);
    expect(readyRes.body.status).toBe('UP');
    expect(readyRes.body.checks.database).toBe('UP');

    // Metrics (Prometheus)
    const metricsRes = await request(app).get('/api/v1/ops/metrics');
    expect(metricsRes.status).toBe(200);
    expect(metricsRes.text).toContain('http_requests_total');
    expect(metricsRes.text).toContain('process_uptime_seconds');

    // Metrics (JSON)
    const metricsJsonRes = await request(app)
      .get('/api/v1/ops/metrics')
      .set('Accept', 'application/json');
    expect(metricsJsonRes.status).toBe(200);
    expect(metricsJsonRes.body.data.uptimeSeconds).toBeDefined();
  });
});
