# IMPLEMENTATION PART 2 — Authentication & Onboarding

> **Demo Digital Wallet** — Backend & API Build Plan
> Part 2 of 4. Google OIDC (Authorization Code + PKCE), restricted onboarding sessions, Argon2id transaction PIN with lockout policy, and **exactly-once** initial demo funding (৳100,000 / 10,000,000 poisha) via the ledger.

---

## 2.1 Goal & Scope

**Goal:** A user can sign in with Google, complete PIN setup, and receive exactly one funded BDT wallet — with every step idempotent, rate-limited, and audited.

**In scope**
- Google OIDC: `start` / `callback` with PKCE, state, nonce; `auth_flow_contexts` persistence (encrypted verifier).
- Session lifecycle: restricted `ONBOARDING` + `APPLICATION` sessions, access/refresh tokens, rotation, revocation, reuse detection (token family).
- `GET /me`, `PATCH /me`, `POST /auth/refresh`, `POST /auth/logout`.
- Transaction PIN: 6-digit policy + denylist, Argon2id + pepper hashing, per-user failure tracking with durable 30-min lock, `POST /security/pin/setup`.
- Exactly-once initial funding in the same transaction as PIN setup completion (idempotency-scoped, unique partial index on initial funding beneficiary).
- Audit + outbox rows for auth/PIN/funding events.

**Out of scope (later parts):** transfers, money requests, history, notifications delivery, PIN change/reset (Part 4).

---

## 2.2 Roadmap (steps in dependency order)

1. **OIDC helper** (`packages/auth`): `generateAuthUrl`, `exchangeCodeForTokens`, `verifyIdToken` (issuer/audience/signature/expiry/email_verified), state/nonce/PKCE generators. Provider boundary abstracted for mocking.
2. **Flow context service**: upsert `auth_flow_contexts` with SHA-256 `state_hash`/`nonce_hash`, encrypted `pkce_verifier_ciphertext`, `expires_at` (10 min), consume-once (`consumed_at`), purpose `LOGIN`/`PIN_RESET`.
3. **Identity linking**: `auth_identities` upsert by `(provider, provider_subject)`; resolve by verified Google email; no silent merge on conflict (safe account-conflict error).
4. **Sessions**: `auth_sessions` rows with `token_hash` (SHA-256 of random refresh token), `token_family_id`, `session_type`, `pin_version` snapshot, expiry, `revoked_at`; rotation + family-reuse revocation.
5. **Access tokens**: short-lived signed JWT (5–15 min) with `sessionId` + `userId` + `pinVersion` claims; HttpOnly cookie arrangement or Bearer. Never put PIN/balance in claims.
6. **Auth middleware**: `requireAuth` (active user), `requireOnboarding` (PENDING_PIN restricted session); resolve actor from verified session only.
7. **PIN service**: policy check (exactly 6 digits, no trivial/sequential/repeated, denylist), Argon2id hash with unique salt + pepper, verify with constant-time compare, failure counter → durable `pin_locked_until` after 5 fails/15 min.
8. **`POST /security/pin/setup`**: require onboarding session + `Idempotency-Key`; in one transaction: set pin fields, `status → ACTIVE`, `pin_version++`, create wallet + ledger account, post `INITIAL_FUNDING` (10,000,000 poisha), insert audit + outbox, complete idempotency row. Return 201 with balance.
9. **`GET /me` / `PATCH /me` / refresh / logout**: wire to session service.
10. **Rate limits**: implement Redis-backed limits now (Part 1 stubbed the interface) — auth start/callback, PIN failures, general API. DB-backed fallback for PIN lock so Redis downtime cannot bypass brute-force control.
11. **Audit + outbox**: `audit_logs` for login success/failure, PIN setup, session revocation; `outbox_events` for funding + security events (consumed in Part 4).

---

## 2.3 Deliverables / Files

| Path | Purpose |
| --- | --- |
| `packages/auth/src/oidc.ts` (new) | Google OIDC helpers (PKCE/state/nonce/verify) |
| `packages/auth/src/session.ts` (new) | Session create/rotate/revoke + reuse detection |
| `packages/auth/src/pin.ts` (rewrite) | Argon2id PIN hash/verify + policy + lockout |
| `packages/auth/src/index.ts` | Export new modules |
| `packages/domain/src/auth/flow-context.service.ts` | flow context CRUD + consume |
| `packages/domain/src/auth/identity.service.ts` | Google identity upsert/link |
| `packages/domain/src/auth/session.service.ts` | session lifecycle (calls `packages/auth`) |
| `packages/domain/src/onboarding/onboarding.service.ts` | PIN setup + funding orchestration |
| `packages/domain/src/wallet/wallet.factory.ts` | wallet + ledger account creation |
| `packages/domain/src/ledger/funding.service.ts` | INITIAL_FUNDING posting (shared with Part 3 transfer service) |
| `apps/api/src/routes/auth.ts` (new) | google start/callback, refresh, logout |
| `apps/api/src/routes/me.ts` (new) | GET/PATCH /me |
| `apps/api/src/routes/security.ts` (new) | POST /security/pin/setup |
| `apps/api/src/middleware/auth.ts` (rewrite) | requireAuth / requireOnboarding |
| `apps/api/src/middleware/rate-limit.ts` (fill) | Redis impl + DB fallback for PIN |
| `packages/validation/src/auth.ts` (new) | pin setup/confirm, returnTo, refresh |
| `packages/validation/src/security.ts` (new) | PIN policy schema shared with service |

---

## 2.4 API Specification (Part 2 endpoints)

### `GET /api/v1/auth/google/start`
- **Auth:** none. **Query:** optional `returnTo` (validated, allowlisted).
- **Behavior:** create state/nonce/PKCE → store `auth_flow_contexts` (purpose `LOGIN`) → 302 to Google authorize URL.
- **Errors:** `400 VALIDATION_ERROR` (bad returnTo), `503 PROVIDER_UNAVAILABLE`.

### `GET /api/v1/auth/google/callback`
- **Auth:** Google `code` + `state`.
- **Behavior:** verify state/nonce (consume once), exchange code (PKCE), verify ID token, resolve/upsert identity, create user if new (`PENDING_PIN`), create restricted `ONBOARDING` session, set cookies, redirect to `/onboarding/pin` (new) or `/dashboard` (active).
- **Errors:** `400 INVALID_STATE`/`INVALID_NONCE`, `401 UNAUTHENTICATED` (unverified email), `409 ACCOUNT_CONFLICT`, `403 SUSPENDED`.

### `POST /api/v1/auth/refresh`
- **Auth:** refresh cookie.
- **Behavior:** rotate refresh token (new family id, revoke old row), return/set short-lived access token. Reuse of revoked token → revoke entire family.
- **Errors:** `401 SESSION_EXPIRED`, `401 SESSION_REVOKED`.

### `POST /api/v1/auth/logout`
- **Auth:** application session. Idempotent. Revokes current refresh session + clears cookies. → 204.

### `GET /api/v1/me`
- **Auth:** active or onboarding session.
- **Response:**
```json
{ "data": { "id": "...", "name": "...", "email": "...", "avatarUrl": null,
            "status": "PENDING_PIN", "pinConfigured": false, "createdAt": "..." },
  "meta": { "requestId": "req_..." } }
```

### `PATCH /api/v1/me`
- **Auth:** active user. **Body:** `{ "name": "Display Name" }`.
- **Validation:** trimmed 1–100 chars. Email not editable. → 200 updated user.

### `POST /api/v1/security/pin/setup`
- **Auth:** restricted `PENDING_PIN` onboarding session.
- **Header:** `Idempotency-Key` **required**.
- **Body:** `{ "pin": "123789", "confirmPin": "123789" }`.
- **Behavior (single transaction):**
  1. Lock/idempotency claim (`PIN_SETUP`).
  2. Validate policy; hash with Argon2id+pepper.
  3. Create wallet + `WALLET_LIABILITY` ledger account.
  4. Post `INITIAL_FUNDING` 10,000,000 poisha (debit DEMO_FUNDING_EQUITY, credit wallet).
  5. `users.status → ACTIVE`, `pin_version++`, `pin_set_at`.
  6. Audit + outbox rows; idempotency `COMPLETED`.
  7. Promote onboarding session → application session (or issue application tokens).
- **Response 201:**
```json
{ "data": { "initialFundingReference": "TXN-...", "balancePoisha": "10000000",
            "currency": "BDT" },
  "meta": { "requestId": "req_..." } }
```
- **Errors:** `400 VALIDATION_ERROR` (policy), `403 PIN_LOCKED`, `409 IDEMPOTENCY_CONFLICT`/`IDEMPOTENCY_IN_PROGRESS`, `409 ONBOARDING_EXPIRED`/`ALREADY_CONFIGURED` (replay returns existing outcome).

---

## 2.5 Validation Schemas (Part 2)

### PIN setup (PRD §6.2, §14.3, §16.4)
```ts
export const pinSchema = z
  .string()
  .regex(/^[0-9]{6}$/, 'PIN must be exactly 6 digits');

export const pinSetupSchema = z.object({
  pin: pinSchema,
  confirmPin: pinSchema,
}).refine((v) => v.pin === v.confirmPin, 'PINs do not match')
  .refine((v) => !TRIVIAL_PINS.has(v.pin) && !sequential(v.pin) && !repeated(v.pin),
           'PIN is too easy to guess');
```
- Denylist: `000000, 123456, 112233, 654321, 111111…999999, birth-year-like, etc.` (see `packages/auth/src/pin-policy.ts`).

### returnTo
```ts
export const returnToSchema = z.string().max(500).refine((v) => v.startsWith('/'), 'must be a relative path');
// server also enforces allowlist of allowed routes/origins
```

### Refresh / logout
```ts
// no body; refresh reads HttpOnly cookie
```

---

## 2.6 Backend Logic (Part 2)

### 2.6.1 Google OIDC (PRD §16.2)
- Use maintained library (`openid-client` or `google-auth-library`); never hand-validate signatures.
- `state` (128-bit random), `nonce` (128-bit random), PKCE `verifier`/`challenge` (S256).
- Store SHA-256 `state_hash`, `nonce_hash`, encrypted verifier; expire 10 min; consume once.
- Verify: issuer, audience, expiry, nonce, signature, `email_verified === true`. Extract only needed claims (sub, email, name, picture).
- Access/refresh tokens from Google are never stored.

### 2.6.2 Session lifecycle (PRD §16.3)
- Refresh token: 256-bit random; store `SHA-256(token)` in `auth_sessions.token_hash`; `token_family_id` for reuse detection.
- Rotation: on refresh, revoke old row, insert new row with same family (pin_version snapshot current).
- Reuse detection: a revoked row presented again → revoke all rows in family + audit + alert.
- Access token: JWT (asymmetric where feasible) `{ sub: userId, sid: sessionId, pv: pinVersion, exp, iat, iss, aud }`. TTL 5–15 min. Never include PIN/balance.
- Cookies: `Secure`, `HttpOnly`, `SameSite=Lax`; CSRF protection for cookie-authenticated mutations (origin check + CSRF token).
- `pin_version` claim must equal user's current `pin_version`; mismatch → re-login (invalidates after PIN change/reset).

### 2.6.3 PIN security (PRD §16.4)
- Argon2id params tuned to ~100–250 ms verify; pepper from `PIN_PEPPER` appended to PIN before hashing; unique per-user salt.
- Failure handling: on invalid PIN, increment counter (Redis + durable DB timestamp). After 5 failures / 15 min → `users.pin_locked_until = now + 30 min`; return `403 PIN_LOCKED`. Successful verify resets counter.
- Constant-time compare via argon2 library verify.
- Clear PIN references from memory right after hashing/verifying; ensure logs redact `pin`/`confirmPin`/`currentPin`/`newPin` fields.

### 2.6.4 Exactly-once funding (PRD §9.3)
- Deterministic uniqueness: partial unique index on `financial_transactions(beneficiary_user_id) WHERE type='INITIAL_FUNDING'` + one wallet per user.
- Idempotency scope `(user_id, 'PIN_SETUP', key)`; funding and PIN activation commit together; duplicate setup/login returns existing result (replay idempotency row) and never creates a second funding.
- Ledger: debit `DEMO_FUNDING_EQUITY` (10,000,000), credit wallet liability (10,000,000); `INITIAL_FUNDING`; wallet balance 10,000,000.

### 2.6.5 Rate limits (PRD §16.6) — Part 2 subset
- Google auth start: 10/15 min/IP. Callback: 30/hour/IP.
- PIN verification failures: 5/15 min/user → durable lock (DB fallback if Redis down).
- General authenticated API: 120/min/user, 300/min/IP.
- Idempotency keys: 200 new/day/user/operation class.
- All return `429 RATE_LIMITED` with retry metadata; financial/PIN actions fail closed if controls unavailable.

---

## 2.7 Definition of Done (Part 2)

- [ ] Google login round-trip works end-to-end (mocked provider in tests) with PKCE/state/nonce verification.
- [ ] Callback consumes state once; replaying state fails; unverified email rejected.
- [ ] New user → `PENDING_PIN` + `ONBOARDING` session; `GET /me` reflects state.
- [ ] PIN setup rejects non-6-digit, mismatched, trivial PINs; stores only Argon2id+pepper hash (no plaintext).
- [ ] 5 wrong PINs → `403 PIN_LOCKED` for 30 min (survives Redis restart — durable DB lock).
- [ ] Completing onboarding creates exactly 1 wallet, 1 funding transaction, 2 balanced entries, balance `10000000`, and `INITIAL_FUNDING` outbox/audit rows.
- [ ] Repeating callback/PIN-setup/login never issues additional funds (replays original result).
- [ ] Refresh rotates token; reuse of revoked token revokes family.
- [ ] Logout revokes session + clears cookies; idempotent.
- [ ] Audit rows exist for login success/failure, PIN setup, session revocation; no PIN/hash/token/cookie in logs.

---

## 2.8 Tests to add now

- Unit: PIN policy (all reject cases), fingerprint excludes PIN, flow-context consume-once, session rotation/reuse revocation.
- Integration (real PG): OIDC callback with mocked provider; duplicate callbacks; concurrent PIN setup under same idempotency key → exactly one funding; wrong-PIN lockout; refresh rotation + family revocation; logout.
- Concurrency: two simultaneous PIN setups (same/different keys) → one funding, `409 IDEMPOTENCY_IN_PROGRESS`/conflict handling correct.
- Security: unverified email rejected; state/nonce tamper rejected; `pin` fields never appear in logs.
