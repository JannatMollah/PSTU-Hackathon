# IMPLEMENTATION PART 1 — Foundation & Infrastructure

> **Demo Digital Wallet** — Backend & API Build Plan
> Part 1 of 4. This part lays the shared foundation every later part depends on: configuration, database verification, shared types, validation schemas, money/reference utilities, Express middleware, and health endpoints.

---

## 1.1 Goal & Scope

**Goal:** Make the repository boot-able, type-safe, and DB-correct so Parts 2–4 can be built on a verified foundation.

**In scope**
- Typed environment configuration for all secrets/URLs (`.env` + `packages/config`).
- Verify/complete the Prisma schema ↔ canonical `database_schema.sql`; ensure the baseline migration applies cleanly with the seed (DEMO_FUNDING_EQUITY).
- Shared API envelope types matching PRD §14.1 (`{ data, meta }`, `{ error, meta }`).
- Shared validation schemas: money decimal strings, emails, note length, cursor pagination, idempotency key.
- Utility layer: money parse/format (poisha ↔ decimal string), public reference generators (`TXN-<ULID>`, `REQ-<ULID>`, `req_` request IDs), error codes.
- Express app hardening: request ID middleware, PRD-compliant error handler, validation middleware, health live/ready endpoints.
- Database transaction helper for interactive transactions with bounded retry.
- Placeholder domain package (`packages/domain`) skeleton — filled in Parts 2–3.

**Out of scope (later parts):** OIDC, sessions, PIN, wallet/ledger, transfers, money requests, notifications, reconciliation.

---

## 1.2 Roadmap (steps in dependency order)

1. **Env & config**: extend `packages/config/src/env.ts` with a typed, validated `ENV` object (DB, Redis, Google OIDC, JWT/cookie secrets, PIN pepper, rate-limit knobs, app URL origins).
2. **Database verification**: run `prisma migrate dev` against the baseline; confirm seed rows exist:
   - `ledger_accounts` → `DEMO_FUNDING_EQUITY_BDT` (type `DEMO_FUNDING_EQUITY`, currency `BDT`)
   - `system_accounts` → purpose `DEMO_FUNDING`
3. **Shared types** (`packages/types`): rewrite to the PRD envelopes; add `Poisha` alias (`bigint`), `MoneyString`, domain DTO stubs.
4. **Validation schemas** (`packages/validation`): add `common.ts` (money, idempotency-key, cursor, note), `user.ts`, `wallet.ts` (search), `pagination.ts`. Keep Zod v4+.
5. **Utils** (`packages/utils`): add `money.ts`, `reference.ts`, `idempotency.ts` (fingerprint SHA-256), `request-id.ts`, extend `errors.ts` with PRD codes.
6. **API infrastructure**: request-ID middleware, updated `error-handler.ts` (envelope + fieldErrors), `validate.ts` (body/query/params/headers), `auth.ts` stub (to be filled in Part 2), rate-limit middleware stub (Redis in Part 4, DB fallback for PIN).
7. **Health endpoints**: `GET /health/live` and `GET /health/ready` (DB check; Redis optional).
8. **Domain skeleton**: create `packages/domain` package (empty service stubs + shared transaction helper), wire into `apps/api`.
9. **Tests & gates**: unit tests for money/reference/validation; migration smoke test.

---

## 1.3 Deliverables / Files

| Path | Purpose |
| --- | --- |
| `packages/config/src/env.ts` (rewrite) | Validated typed `ENV` |
| `packages/config/src/index.ts` | Export `ENV`, `APP_CONFIG`, helpers |
| `.env.example` (extend) | All required + optional vars documented |
| `packages/database/prisma/schema.prisma` | Verify parity; no changes unless gap found |
| `packages/database/src/transaction.ts` (new) | Interactive transaction + bounded retry helper |
| `packages/database/src/index.ts` | Export transaction helper |
| `packages/types/src/api.ts` | `ApiSuccess`, `ApiError`, `PaginatedEnvelope`, `PageInfo` |
| `packages/types/src/common.ts` | `Poisha`, `MoneyString`, `IdempotencyKey`, `Cursor` |
| `packages/types/src/index.ts` | Re-exports |
| `packages/validation/src/common.ts` | money, idempotency, note, cursor schemas |
| `packages/validation/src/pagination.ts` | Cursor pagination query schema |
| `packages/validation/src/user.ts` | update profile schema (name) |
| `packages/utils/src/money.ts` (new) | poisha ⇄ decimal-string, bounds, BDT display |
| `packages/utils/src/reference.ts` (new) | `TXN-`/`REQ-` ULID-ish refs, `req_` IDs |
| `packages/utils/src/idempotency.ts` (new) | canonical request fingerprint |
| `packages/utils/src/errors.ts` | add PRD error codes + envelope mapper |
| `apps/api/src/middleware/request-id.ts` (new) | requestId correlation |
| `apps/api/src/middleware/error-handler.ts` (rewrite) | PRD error envelope |
| `apps/api/src/middleware/validate.ts` (rewrite) | Zod body/query/params/headers |
| `apps/api/src/middleware/rate-limit.ts` (new, stub) | interface; Redis impl in Part 4 |
| `apps/api/src/routes/health.ts` (rewrite) | `/health/live`, `/health/ready` |
| `apps/api/src/routes/index.ts` | mount health + future routers |
| `packages/domain/package.json`, `src/index.ts`, `src/tx.ts` | skeleton domain package |

---

## 1.4 API Specification (Part 1 endpoints)

### `GET /api/v1/health/live`
- **Auth:** none (public, minimal).
- **Response 200:**
```json
{ "data": { "status": "ok", "uptime": 12.34 }, "meta": { "requestId": "req_..." } }
```

### `GET /api/v1/health/ready`
- **Auth:** none (public but details minimal).
- **Behavior:** runs `SELECT 1` against PostgreSQL; if DB down → 503.
```json
{ "data": { "status": "ready", "checks": { "database": "ok", "redis": "degraded" } }, "meta": { "requestId": "req_..." } }
```
- **Errors:** `503 SERVICE_UNAVAILABLE` when DB unreachable.

### Shared envelope (all responses, all parts)
```json
// success
{ "data": {}, "meta": { "requestId": "req_..." } }
// error
{ "error": { "code": "VALIDATION_ERROR", "message": "...", "fieldErrors": {} }, "meta": { "requestId": "req_..." } }
```

---

## 1.5 Validation Schemas (Part 1)

### Money string (PRD §8.2)
```ts
// packages/validation/src/common.ts
export const moneyStringSchema = z
  .string()
  .regex(/^[0-9]+$/, 'amount must be a non-negative integer string (poisha)')
  .refine((v) => BigInt(v) <= MAX_AMOUNT_POISHA, 'amount exceeds max'); // 10_000_000 for MVP ops
```
- Converts to `bigint` inside the server only; never use JS `Number` for arithmetic.
- Min 1 poisha enforced at service layer (positive).

### Idempotency key (PRD §12.1/§12.3)
```ts
export const idempotencyKeySchema = z
  .string()
  .min(1).max(128)
  .regex(/^[0-9a-fA-F-]{1,128}$/, 'invalid idempotency key'); // UUID v4/v7
```

### Note (PRD §8.2)
```ts
export const noteSchema = z.string().trim().max(280).optional();
```

### Cursor pagination (PRD §14.5)
```ts
export const cursorPaginationSchema = z.object({
  cursor: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
```

### Update profile (PRD §14.2 `PATCH /me`)
```ts
export const updateMeSchema = z.object({ name: z.string().trim().min(1).max(100) });
```

---

## 1.6 Backend Logic (Part 1)

### 1.6.1 Money utilities (`packages/utils/src/money.ts`)
- `parseMoneyToBigInt(s: string): bigint` — regex-validated, `BigInt(s)`.
- `formatPoisha(v: bigint): string` — `v.toString()` (decimal string, never scientific).
- `poishaToBdt(v: bigint): string` — `(v/100).toFixed(2)` via string math.
- `bdtDisplay(v: bigint): string` — `Intl.NumberFormat('en-BD', { style:'currency', currency:'BDT' })`.
- `MONEY_LIMITS` — `MIN_AMOUNT_POISHA = 1n`, `MAX_OPERATION_AMOUNT_POISHA = 10_000_000n`, `INITIAL_FUNDING_AMOUNT_POISHA = 10_000_000n`.

### 1.6.2 Reference generator (`packages/utils/src/reference.ts`)
- `generatePublicReference(prefix: 'TXN' | 'REQ'): string` → `${prefix}-${ulid26()}` matching regex `^TXN-[0-9A-HJKMNP-TV-Z]{26}$` / `^REQ-[0-9A-HJKMNP-TV-Z]{26}$` (Crockford base32 alphabet, no I/L/O/U).
- `generateRequestId(): string` → `req_<random>`.

### 1.6.3 Idempotency fingerprint (`packages/utils/src/idempotency.ts`)
- `fingerprintOperation(input: CanonicalInput): string` — canonicalize `{ operation, route, userId, recipientId|requestId, currency, amountPoisha, note }` → `SHA-256` hex. **Never include PIN.**

### 1.6.4 Transaction helper (`packages/database/src/transaction.ts`)
```ts
export async function withTx<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  opts?: { maxRetries?: number; label?: string },
): Promise<T>;
```
- Wraps `prisma.$transaction(fn, { isolationLevel, timeout })`.
- Retries `P2034` (deadlock/serialization) with exponential backoff + jitter, bounded (default 3).
- Records attempts in structured log (no PIN data).

### 1.6.5 Error handler rewrite
- Attach `requestId` from middleware.
- Map `AppError`/Zod errors to PRD codes:
  - `400 VALIDATION_ERROR` (with `fieldErrors`)
  - `401 UNAUTHENTICATED`
  - `403 FORBIDDEN`, `403 PIN_LOCKED`
  - `404 NOT_FOUND`
  - `409 IDEMPOTENCY_CONFLICT`, `409 IDEMPOTENCY_IN_PROGRESS`, `409 STATE_CONFLICT`
  - `422 INSUFFICIENT_FUNDS`, `422 INVALID_PIN`
  - `429 RATE_LIMITED`
  - `500 INTERNAL_ERROR`
- Never leak stack traces / DB details. Structured log includes `requestId`, actor (if any), operation, outcome, latency.

### 1.6.6 Health readiness
- `GET /health/ready`: `SELECT 1` via `prisma.$queryRaw`. On failure → 503. Redis check optional in Part 1 (report `degraded`).

---

## 1.7 Configuration (`.env.example` additions)

```bash
# Database (existing)
DATABASE_URL=postgresql://postgres:jmjm@localhost:5432/pstu_hackathon

# API
PORT=4000
NODE_ENV="development"
API_PUBLIC_BASE_URL="http://localhost:4000"
WEB_APP_BASE_URL="http://localhost:3000"
CORS_ORIGINS="http://localhost:3000"

# Google OIDC (Part 2)
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI="http://localhost:4000/api/v1/auth/google/callback"

# Session/token secrets (Part 2)
SESSION_COOKIE_SECRET=
ACCESS_TOKEN_SECRET=
REFRESH_TOKEN_SECRET=
ACCESS_TOKEN_TTL_SECONDS=900
REFRESH_TOKEN_TTL_SECONDS=2592000

# PIN (Part 2)
PIN_PEPPER=

# Redis (Part 4)
REDIS_URL=redis://localhost:6379
```

`packages/config/src/env.ts` validates presence in production and defaults in development; throws at startup if required var missing (no silent failures).

---

## 1.8 Definition of Done (Part 1)

- [ ] `pnpm install` clean; `pnpm build` passes for all packages touched.
- [ ] `prisma migrate dev` applies baseline; seed rows verified (`DEMO_FUNDING_EQUITY_BDT` ledger + system account).
- [ ] Envelope shape matches PRD §14.1 for every current route (health included).
- [ ] Money utilities unit-tested (parse, format, bounds, bigint safety > 2^53).
- [ ] Reference generator outputs match DB regexes.
- [ ] Error handler returns PRD codes + `fieldErrors`; no stack traces leaked.
- [ ] `GET /health/live` & `/health/ready` respond correctly (incl. DB-down → 503).
- [ ] Idempotency fingerprint excludes PIN; unit-tested for canonicalization.
- [ ] Domain package skeleton compiles and is importable from `apps/api`.

---

## 1.9 Tests to add now (run in CI)

- `packages/utils` unit: money parse/format/display, reference format regex, fingerprint stability/absence of PIN.
- `packages/validation` unit: money string reject (negative, non-digit, overflow), idempotency key, note bounds, cursor.
- `packages/database`: migration smoke test (tables + seed exist; constraints present: `financial_transactions_reference_key`, partial unique initial funding, deferred triggers registered).
- `apps/api`: integration test for health endpoints + error envelope shape + requestId correlation.
