import { describe, expect, it, beforeAll } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../app.js';
import { setOidcProvider, MockOidcProvider } from '@repo/auth';

describe('Auth & Onboarding Endpoints (Part 2 API Integration)', () => {
  const app = createApp();
  let mockProvider: MockOidcProvider;

  beforeAll(() => {
    mockProvider = new MockOidcProvider();
    setOidcProvider(mockProvider);
  });

  it('GET /api/v1/health/live and ready should return ok status', async () => {
    const liveRes = await request(app).get('/api/v1/health/live');
    expect(liveRes.status).toBe(200);
    expect(liveRes.body.data.status).toBe('ok');

    const readyRes = await request(app).get('/api/v1/health/ready');
    expect(readyRes.status).toBe(200);
    expect(readyRes.body.data.status).toBe('ready');
    expect(readyRes.body.data.checks.database).toBe('ok');
  });

  it('End-to-end user onboarding: Google Start -> Callback -> GET /me -> PIN Setup -> Replay -> Refresh -> Logout', async () => {
    const timestamp = Date.now();
    const testEmail = `api_user_${timestamp}@example.com`;
    const testSub = `google_sub_${timestamp}`;

    mockProvider.mockUser = {
      sub: testSub,
      email: testEmail,
      email_verified: true,
      name: 'API Test User',
      picture: 'https://example.com/avatar.jpg',
    };

    // ─── 1. Start Google OIDC ─────────────────────────────────────────
    const startRes = await request(app)
      .get('/api/v1/auth/google/start')
      .set('Accept', 'application/json');

    expect(startRes.status).toBe(200);
    expect(startRes.body.data.authUrl).toContain('https://accounts.google.com');
    const state = startRes.body.data.state;
    expect(state).toBeDefined();

    // ─── 2. Google Callback ───────────────────────────────────────────
    const callbackRes = await request(app)
      .get('/api/v1/auth/google/callback')
      .query({ code: 'mock_auth_code', state })
      .set('Accept', 'application/json');

    expect(callbackRes.status).toBe(200);
    expect(callbackRes.body.data.user.email).toBe(testEmail);
    expect(callbackRes.body.data.user.status).toBe('PENDING_PIN');
    expect(callbackRes.body.data.sessionType).toBe('ONBOARDING');
    expect(callbackRes.body.data.accessToken).toBeDefined();

    const accessToken = callbackRes.body.data.accessToken;
    const cookies = callbackRes.headers['set-cookie'] as unknown as string[];
    expect(cookies).toBeDefined();

    // Extract refreshToken cookie
    const refreshTokenCookie = cookies.find((c) => c.startsWith('refreshToken='));
    expect(refreshTokenCookie).toBeDefined();
    const rawRefreshToken = refreshTokenCookie?.split(';')[0]?.split('=')[1];
    expect(rawRefreshToken).toBeDefined();

    // ─── 3. GET /api/v1/me (Onboarding session) ───────────────────────
    const meOnboardingRes = await request(app)
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(meOnboardingRes.status).toBe(200);
    expect(meOnboardingRes.body.data.status).toBe('PENDING_PIN');
    expect(meOnboardingRes.body.data.pinConfigured).toBe(false);

    // ─── 4. Attempt protected active-only route (PATCH /me should fail for PENDING_PIN) ─
    const patchPendingRes = await request(app)
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'New Name' });

    expect(patchPendingRes.status).toBe(403);
    expect(patchPendingRes.body.error.code).toBe('FORBIDDEN');

    // ─── 5. PIN Setup Validation Errors ───────────────────────────────
    // Missing idempotency key
    const pinNoKeyRes = await request(app)
      .post('/api/v1/security/pin/setup')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ pin: '839201', confirmPin: '839201' });
    expect(pinNoKeyRes.status).toBe(400);

    // Trivial sequential PIN (123456)
    const pinTrivialRes = await request(app)
      .post('/api/v1/security/pin/setup')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ pin: '123456', confirmPin: '123456' });
    expect(pinTrivialRes.status).toBe(400);

    // Mismatched PIN
    const pinMismatchRes = await request(app)
      .post('/api/v1/security/pin/setup')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ pin: '839201', confirmPin: '839202' });
    expect(pinMismatchRes.status).toBe(400);

    // ─── 6. Valid PIN Setup (Atomic funding of 10,000,000 poisha) ───────
    const idempotencyKey = randomUUID();
    const pinSetupRes = await request(app)
      .post('/api/v1/security/pin/setup')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({ pin: '839201', confirmPin: '839201' });

    expect(pinSetupRes.status).toBe(201);
    expect(pinSetupRes.body.data.initialFundingReference).toMatch(/^TXN-[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(pinSetupRes.body.data.balancePoisha).toBe('10000000');
    expect(pinSetupRes.body.data.currency).toBe('BDT');

    // ─── 7. Idempotent Replay of PIN Setup ─────────────────────────────
    const pinReplayRes = await request(app)
      .post('/api/v1/security/pin/setup')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({ pin: '839201', confirmPin: '839201' });

    expect(pinReplayRes.status).toBe(201);
    expect(pinReplayRes.body.data.initialFundingReference).toBe(
      pinSetupRes.body.data.initialFundingReference,
    );
    expect(pinReplayRes.body.data.balancePoisha).toBe('10000000');

    // ─── 8. GET /api/v1/me (Active user) ──────────────────────────────
    // Refresh tokens to get APPLICATION session access token
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `refreshToken=${rawRefreshToken}`);

    expect(refreshRes.status).toBe(200);
    const activeAccessToken = refreshRes.body.data.accessToken;
    expect(activeAccessToken).toBeDefined();

    const meActiveRes = await request(app)
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${activeAccessToken}`);

    expect(meActiveRes.status).toBe(200);
    expect(meActiveRes.body.data.status).toBe('ACTIVE');
    expect(meActiveRes.body.data.pinConfigured).toBe(true);

    // ─── 9. PATCH /api/v1/me (Update display name) ────────────────────
    const patchRes = await request(app)
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${activeAccessToken}`)
      .send({ name: 'Updated Full Name' });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.name).toBe('Updated Full Name');

    // ─── 10. POST /api/v1/auth/logout ─────────────────────────────────
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${activeAccessToken}`)
      .set('Cookie', `refreshToken=${rawRefreshToken}`);

    expect(logoutRes.status).toBe(204);
  });

  it('should reject Google callback when email is unverified', async () => {
    const timestamp = Date.now();
    mockProvider.mockUser = {
      sub: `unverified_${timestamp}`,
      email: `unverified_${timestamp}@example.com`,
      email_verified: false,
      name: 'Unverified User',
    };

    const startRes = await request(app)
      .get('/api/v1/auth/google/start')
      .set('Accept', 'application/json');

    const state = startRes.body.data.state;

    const callbackRes = await request(app)
      .get('/api/v1/auth/google/callback')
      .query({ code: 'mock_code', state });

    expect(callbackRes.status).toBe(401);
  });

  it('should reject replaying an already consumed Google callback state', async () => {
    const timestamp = Date.now();
    mockProvider.mockUser = {
      sub: `replay_${timestamp}`,
      email: `replay_${timestamp}@example.com`,
      email_verified: true,
      name: 'Replay User',
    };

    const startRes = await request(app)
      .get('/api/v1/auth/google/start')
      .set('Accept', 'application/json');

    const state = startRes.body.data.state;

    // First callback consumes state
    const firstRes = await request(app)
      .get('/api/v1/auth/google/callback')
      .query({ code: 'mock_code', state })
      .set('Accept', 'application/json');
    expect(firstRes.status).toBe(200);

    // Second callback with same state must fail with 400
    const secondRes = await request(app)
      .get('/api/v1/auth/google/callback')
      .query({ code: 'mock_code', state })
      .set('Accept', 'application/json');
    expect(secondRes.status).toBe(400);
  });

  it('should seamlessly log in an existing registered user on repeat Google authentication', async () => {
    const timestamp = Date.now();
    const existingEmail = `repeat_user_${timestamp}@example.com`;
    const existingSub = `google_sub_repeat_${timestamp}`;

    mockProvider.mockUser = {
      sub: existingSub,
      email: existingEmail,
      email_verified: true,
      name: 'Repeat User',
      picture: 'https://example.com/avatar.jpg',
    };

    // 1. Initial Google registration
    const startRes1 = await request(app)
      .get('/api/v1/auth/google/start')
      .set('Accept', 'application/json');
    const callbackRes1 = await request(app)
      .get('/api/v1/auth/google/callback')
      .query({ code: 'mock_code', state: startRes1.body.data.state })
      .set('Accept', 'application/json');
    expect(callbackRes1.status).toBe(200);
    expect(callbackRes1.body.data.isNewUser).toBe(true);
    expect(callbackRes1.body.data.user.status).toBe('PENDING_PIN');

    // 2. Set up PIN to make user ACTIVE
    const accessToken1 = callbackRes1.body.data.accessToken;
    const pinRes = await request(app)
      .post('/api/v1/security/pin/setup')
      .set('Authorization', `Bearer ${accessToken1}`)
      .set('Idempotency-Key', randomUUID())
      .send({ pin: '839201', confirmPin: '839201' });
    expect(pinRes.status).toBe(201);

    // 3. User logs in AGAIN via Google
    const startRes2 = await request(app)
      .get('/api/v1/auth/google/start')
      .set('Accept', 'application/json');
    const callbackRes2 = await request(app)
      .get('/api/v1/auth/google/callback')
      .query({ code: 'mock_code', state: startRes2.body.data.state })
      .set('Accept', 'application/json');

    expect(callbackRes2.status).toBe(200);
    expect(callbackRes2.body.data.isNewUser).toBe(false);
    expect(callbackRes2.body.data.user.status).toBe('ACTIVE');
    expect(callbackRes2.body.data.sessionType).toBe('APPLICATION');
    expect(callbackRes2.body.data.redirectTo).toBe('/dashboard');
  });
});

