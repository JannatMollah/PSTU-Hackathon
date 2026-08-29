# IMPLEMENTATION PART 4 — Notifications, Operations & Hardening

> **Demo Digital Wallet** — Backend & API Build Plan
> Part 4 of 4. Turns the committed-but-undelivered events from Parts 2–3 into delivered notifications (outbox relay + BullMQ + SSE), adds PIN change/reset, reconciliation, audit/metrics hardening, Redis-backed rate limits, and the full test/security pass that satisfies the PRD Appendix B Definition of Done.

---

## 4.1 Goal & Scope

**Goal:** The system is fully observable, resilient, and abuse-resistant: every outbox event is delivered at-least-once and exactly-once visible to users, PIN lifecycle is complete, financial integrity is continuously verifiable, and the whole app passes the DoD checklist.

**In scope**
- Outbox relay worker (polls `outbox_events` with `FOR UPDATE SKIP LOCKED`, enqueues BullMQ jobs).
- BullMQ consumers: notifications (idempotent via `(user_id, deduplication_key)` unique), SSE fan-out, cleanup jobs (idempotency expiry, request expiry sweep, session expiry).
- Notifications API: list, unread-count, mark-read, read-all.
- `GET /events` SSE stream for real-time balance/notification push.
- PIN change (`POST /security/pin/change`) and PIN reset via authenticated email (`start`/`complete`) — reusing flow contexts, sessions, and the failure policy.
- Reconciliation worker + CLI: re-derive balances from ledger, compare projections, flag exceptions (PRD §9.5).
- Operational hardening: `/health/*` details, metrics (Prometheus or internal counters), audit-log queries, Redis rate-limit full implementation (Part 1 stub), structured logging final pass.
- Security hardening: secrets, CSRF, headers, redaction, rate-limit fail-closed, token family alerts.
- Full end-to-end test suite + load sanity + DoD gate.

**Out of scope:** production deployment, real email/SMS providers, multi-region.

---

## 4.2 Roadmap (steps in dependency order)

1. **BullMQ worker host** (`apps/worker`): new app in the monorepo with Redis-backed queues; graceful shutdown, dead-letter handling, per-job timeouts/retries/backoff.
2. **Outbox relay** (`packages/domain/src/outbox`): poll every N ms (`FOR UPDATE SKIP LOCKED`, batch ≤ 100, order by `created_at`), publish `outbox_event → BullMQ job`; update `outbox_status` `PENDING → PUBLISHED`; `PUBLISHED`→`DELIVERED` handled by consumer; dead-letter after max attempts.
3. **Notification consumer** (`packages/domain/src/notification`): idempotent insert via partial unique index `(user_id, deduplication_key)` where `read_at IS NULL` (PRD schema); create notification from event payloads (`TRANSFER_COMPLETED`, `MONEY_REQUEST_*`, `INITIAL_FUNDING`, security events); publish SSE; `type` + `data` + `deduplication_key` derived from the source transaction/request reference.
4. **SSE hub** (`apps/api/src/sse`): in-memory per-user connection registry (single instance; documented limitation), heartbeat + reconnect with `Last-Event-ID`; events relayed from consumers via Redis pub/sub so API can fan out.
5. **Notifications API**: list (cursor), unread-count, mark-read (idempotent, owner-only), read-all (conditional update where `read_at IS NULL`).
6. **PIN change** (`POST /security/pin/change`): verify current PIN, validate new PIN policy, rehash Argon2id+pepper, `pin_version++`, **revoke all sessions except current**, audit + outbox `PIN_CHANGED`; invalidates all access tokens via `pin_version` claim check.
7. **PIN reset** (`POST /security/pin/reset/start` + `/complete`): start sends email with short-lived signed reset token (we simulate delivery via notification + log in demo; token single-use, TTL 10 min, bound to `auth_flow_contexts` purpose `PIN_RESET`); complete verifies token, sets new PIN, `pin_version++`, revokes all sessions → re-login.
8. **Reconciliation** (`packages/domain/src/reconciliation` + `apps/worker` job + CLI): snapshot balances, recompute each wallet balance from ledger entries (and DEMO_FUNDING_EQUITY), compare to projections; insert `reconciliation_runs` + `reconciliation_exceptions`; alert on drift.
9. **Ops hardening**: `/health/ready` full checks (DB, Redis, queue depth), metrics endpoint, audit-log retention job, idempotency/request/session sweep jobs, Prometheus counters (requests, errors, latency histogram, queue depths, drift flag).
10. **Security hardening pass** (§4.6.6) + full E2E suite + DoD gate (PRD Appendix B).

---

## 4.3 Deliverables / Files

| Path | Purpose |
| --- | --- |
| `apps/worker/package.json`, `tsconfig.json`, `src/index.ts` (new) | BullMQ worker host |
| `packages/domain/src/outbox/outbox-relay.service.ts` (new) | `FOR UPDATE SKIP LOCKED` polling + enqueue |
| `packages/domain/src/notification/notification.service.ts` (new) | Idempotent insert, list, unread, mark-read, read-all |
| `packages/domain/src/notification/notification.consumer.ts` (new) | Job handler: map event → notification row + SSE pub |
| `packages/domain/src/notification/sse.ts` (new) | Per-user hub + Redis pub/sub bridge |
| `packages/domain/src/pin/pin-change.service.ts` (new) | PIN change with session revocation |
| `packages/domain/src/pin/pin-reset.service.ts` (new) | Reset token issue/verify, completion |
| `packages/domain/src/reconciliation/reconciliation.service.ts` (new) | Balance re-derivation + exception capture |
| `packages/domain/src/cleanup/cleanup.jobs.ts` (new) | Idempotency/request/session expiry sweeps |
| `apps/api/src/routes/notifications.ts` (new) | List/unread-count/read/read-all |
| `apps/api/src/routes/events.ts` (new) | `GET /events` SSE |
| `apps/api/src/routes/security.ts` (extend) | `POST /security/pin/change`, reset start/complete |
| `apps/api/src/middleware/rate-limit.ts` (final) | Full Redis implementation, fail-closed |
| `apps/api/src/middleware/security-headers.ts` (new) | CSP/HSTS/X-Content-Type-Options/CSRF |
| `apps/api/src/metrics.ts` (new) | Counter/histogram registry + `/metrics` |
| `apps/api/src/routes/ops.ts` (new) | `/health/*` detailed, `/metrics` |
| `packages/validation/src/security.ts` (extend) | change/reset schemas |
| `packages/validation/src/notifications.ts` (new) | list query schema |
| `apps/worker/src/jobs/*.ts` (new) | Consumer + cleanup + reconciliation job registrations |
| `apps/api/src/sse/hub.ts` (new) | SSE connection registry |

---

## 4.4 API Specification (Part 4 endpoints)

### `GET /api/v1/notifications`
- **Auth:** active user. **Query:** `cursor`, `limit` (≤100, default 20).
- **Response 200 (paginated):**
```json
{ "data": { "items": [ { "notificationId": "...", "type": "TRANSFER_RECEIVED",
             "title": "Money received", "body": "You received ৳50.00 from A",
             "data": { "reference": "TXN-...", "amountPoisha": "5000" },
             "readAt": null, "createdAt": "..." } ],
            "nextCursor": "...", "hasMore": false },
  "meta": { "requestId": "req_..." } }
```

### `GET /api/v1/notifications/unread-count`
- **Auth:** active user.
- **Response 200:** `{ "data": { "unreadCount": 3 }, "meta": { "requestId": "req_..." } }`.

### `PATCH /api/v1/notifications/:notificationId/read`
- **Auth:** active user (owner only).
- **Behavior:** `UPDATE notifications SET read_at = now() WHERE id = ? AND user_id = me AND read_at IS NULL`; idempotent (second call → 200, unchanged).
- **Response 200:** `{ "data": { "notificationId": "...", "readAt": "..." }, "meta": { "requestId": "req_..." } }`.
- **Errors:** `404 NOT_FOUND`.

### `POST /api/v1/notifications/read-all`
- **Auth:** active user.
- **Behavior:** `UPDATE notifications SET read_at = now() WHERE user_id = me AND read_at IS NULL`.
- **Response 200:** `{ "data": { "updatedCount": 3 }, "meta": { "requestId": "req_..." } }`.

### `GET /api/v1/events` (SSE)
- **Auth:** access token via cookie/Bearer; `Last-Event-ID` honored for reconnect.
- **Events:** `notification.created`, `balance.updated` (with new balance + transaction reference). Heartbeat every 15 s. Connection drops are safe — consumers are idempotent and the client re-fetches on reconnect.

### `POST /api/v1/security/pin/change`
- **Auth:** active user. **Header:** `Idempotency-Key` optional.
- **Body:** `{ "currentPin": "123789", "newPin": "987654", "confirmNewPin": "987654" }`.
- **Behavior:** verify current PIN (constant-time; failures count toward lockout), validate new policy, hash new, `pin_version++`, revoke all sessions **except current**, audit + outbox `PIN_CHANGED`.
- **Response 200:** `{ "data": { "changedAt": "..." }, "meta": { "requestId": "req_..." } }`.
- **Errors:** `400 VALIDATION_ERROR`, `403 PIN_LOCKED`, `422 INVALID_PIN`, `422 PIN_REUSE` (new == current, per documented policy).

### `POST /api/v1/security/pin/reset/start`
- **Auth:** active user.
- **Behavior:** creates `auth_flow_contexts` purpose `PIN_RESET` (10-min TTL), stores token hash, sends email (demo: log + notification). Rate-limited (e.g., 3/hour/user).
- **Response 200:** `{ "data": { "status": "SENT" }, "meta": { "requestId": "req_..." } }` — do not reveal whether email exists.

### `POST /api/v1/security/pin/reset/complete`
- **Auth:** none (token-bound). **Body:** `{ "resetToken": "...", "newPin": "123789", "confirmNewPin": "123789" }`.
- **Behavior:** verify single-use token (hash lookup, consume once, TTL), validate policy, set new PIN, `pin_version++`, revoke **all** sessions → re-login, audit + outbox `PIN_RESET_COMPLETED`.
- **Response 200:** `{ "data": { "status": "COMPLETED" }, "meta": { "requestId": "req_..." } }`.
- **Errors:** `400 INVALID_TOKEN`/`TOKEN_EXPIRED`, `409 TOKEN_ALREADY_USED`.

---

## 4.5 Validation Schemas (Part 4)

### PIN change / reset
```ts
export const pinChangeSchema = z.object({
  currentPin: pinSchema,
  newPin: pinSchema,
  confirmNewPin: pinSchema,
}).refine((v) => v.newPin === v.confirmNewPin, 'PINs do not match')
  .refine((v) => v.newPin !== v.currentPin, 'new PIN must differ from current')
  .refine((v) => !TRIVIAL_PINS.has(v.newPin) && !sequential(v.newPin) && !repeated(v.newPin),
           'PIN is too easy to guess');

export const pinResetCompleteSchema = z.object({
  resetToken: z.string().min(16).max(256),
  newPin: pinSchema,
  confirmNewPin: pinSchema,
}).refine((v) => v.newPin === v.confirmNewPin, 'PINs do not match')
  .refine((v) => !TRIVIAL_PINS.has(v.newPin) && !sequential(v.newPin) && !repeated(v.newPin),
           'PIN is too easy to guess');
```

### Notifications list
```ts
export const listNotificationsQuerySchema = z.object({
  cursor: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
```

---

## 4.6 Backend Logic (Part 4)

### 4.6.1 Outbox relay (PRD §18.1)
- Poll loop (every 500 ms–1 s): `SELECT … FROM outbox_events WHERE status='PENDING' ORDER BY created_at LIMIT 100 FOR UPDATE SKIP LOCKED`.
- Enqueue typed BullMQ job per event (queue per class: `notifications`, `sse`, `cleanup`, `reconciliation`); set `outbox_status → PUBLISHED` in the same tx as the skip-locked claim.
- Consumer success → `DELIVERED`; consumer retryable failure → backoff + `attempts`; exceeded → `FAILED` + alert (dead-letter queue).
- Guarantees: at-least-once delivery; consumers idempotent so duplicates are safe.

### 4.6.2 Idempotent notifications (PRD §13.2/§18.2)
- `deduplication_key` derived from source reference + event type, e.g. `transfer:COMPLETED:TXN-…`. Partial unique index `(user_id, deduplication_key) WHERE read_at IS NULL` means replays after a user read the notification insert a new row (acceptable per PRD) but never duplicate while unread.
- Notification types: `TRANSFER_RECEIVED`, `TRANSFER_SENT`, `MONEY_REQUEST_RECEIVED`, `MONEY_REQUEST_ACCEPTED`, `MONEY_REQUEST_DECLINED`, `MONEY_REQUEST_EXPIRED`, `INITIAL_FUNDING_GRANTED`, `PIN_CHANGED`, `PIN_RESET_COMPLETED`, `ACCOUNT_SUSPENDED`.

### 4.6.3 SSE (`GET /events`)
- Registry keyed by `userId`; events pushed via Redis pub/sub (relay consumer publishes; API process subscribes and fans out).
- `balance.updated` payload: `{ userId, reference, newBalancePoisha, occurredAt }` — sent only for events affecting that user (transfer in/out, money-request payment).
- Heartbeat + `Last-Event-ID` replay from notification rows (client-side refetch on gap).

### 4.6.4 PIN change & reset (PRD §6.2, §16.4)
- Change: current PIN verify → new policy → Argon2id+pepper → `pin_version++` → revoke all sessions except current (others 401 on next use via `pin_version` claim mismatch) → audit + outbox.
- Reset: token = 256-bit random, store SHA-256 hash + `expires_at` in `auth_flow_contexts` (purpose `PIN_RESET`), single-use; completion verifies hash, consumes, validates policy, hashes, `pin_version++`, revokes **all** sessions (forces re-login). Demo delivery = log + notification; provider boundary abstracted.
- Both flows respect the 5-fail/15-min lockout (shared counter with login attempts per PRD).

### 4.6.5 Reconciliation (PRD §9.5)
- Job/CLI: (1) insert `reconciliation_runs` (status `RUNNING`, started_at, scope); (2) for each wallet, recompute balance = `SUM(credits) − SUM(debits)` from `ledger_entries`; (3) verify platform `DEMO_FUNDING_EQUITY` balance == 10,000,000 − Σ wallet balances (== 0 drift when using the liability model with initial equity); (4) compare to `wallets.available_balance_poisha`; mismatch → `reconciliation_exceptions` row + alert metric; (5) mark run `COMPLETED`/`FAILED`.
- Never mutates data automatically — only flags; fixes go through audited ops.

### 4.6.6 Security hardening pass (PRD §16)
- Secrets: all in env, never logged; `SESSION_COOKIE_SECRET`, token secrets rotated via dual-key support.
- Headers: CSP (connect-src only API), `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, frame-ancestors none; CSRF: same-site cookies + origin check + CSRF token for state-changing routes (or Bearer-only for API).
- Rate limits final (Redis, fail-closed for financial/PIN when Redis down → DB fallback): all PRD §16.6 limits incl. transfers 10/min + 100/day, searches 30/min, money-request creates 10/hour/pair, idempotency 200/day, auth callbacks, general 120/min/user.
- Logging redaction: `pin`, `confirmPin`, `currentPin`, `newPin`, `resetToken`, tokens, cookies, `Authorization` never logged; requestId correlation everywhere; audit rows for admin/ops actions.
- Error handler final: never leak internals; `fieldErrors` for 400; consistent `429` with `Retry-After`.

### 4.6.7 Observability
- `/health/live`, `/health/ready` (DB + Redis + queue lag), `/metrics` (request count/rate/errors by code, latency histogram, queue depth, outbox lag, reconciliation drift flag).
- Structured logs with `requestId`, actor, operation, outcome, latency; no PII beyond what's required; alert on: outbox FAILED, drift ≠ 0, family-reuse, PIN lockouts.

---

## 4.7 Definition of Done (Part 4)

- [ ] Outbox relay delivers every committed event to a queue; consumers idempotent; failures → backoff → dead-letter with alert; no lost events after restart (at-least-once).
- [ ] Transfer/request/funding events produce exactly the expected notification rows (unread); duplicate job delivery never duplicates unread notifications.
- [ ] Notifications API: list cursor, unread-count, owner-only mark-read idempotent, read-all conditional — all correct.
- [ ] SSE delivers `notification.created` + `balance.updated`; heartbeat keeps connections alive; reconnect with `Last-Event-ID` recovers.
- [ ] PIN change: current-PIN verified, policy enforced, `pin_version++`, all other sessions revoked, old access tokens rejected immediately.
- [ ] PIN reset: single-use token, TTL, policy, all sessions revoked, re-login required; token replay → `TOKEN_ALREADY_USED`.
- [ ] Reconciliation run: recomputed balances == projections (no drift in normal ops); drift writes `reconciliation_exceptions` and raises metric; never auto-mutates.
- [ ] Full PRD §16.6 rate limits enforced (Redis primary, DB fallback for PIN); financial actions fail closed when controls unavailable.
- [ ] Security headers + CSRF + redaction in place; scan of logs shows zero PIN/token/cookie leakage.
- [ ] `/metrics` + detailed `/health/*` respond; outbox lag and drift observable.
- [ ] Entire PRD Appendix B Definition of Done checklist passes for all shipped features.

---

## 4.8 Tests to add now

**Unit:**
- Outbox claim/release logic (skip-locked semantics simulated), status transitions, dead-letter path.
- Notification deduplication key derivation; SSE payload shaping.
- PIN policy for change/reset; token generation/hash/expiry/single-use.

**Integration (real PG + Redis):**
- End-to-end: user A transfers to user B → outbox event → job → notification row for B + SSE event → B marks read → unread-count 0.
- Duplicate job delivery → single unread notification (idempotency via partial unique index).
- Money-request accept → both parties get notifications; decline → requester notified.
- PIN change revokes other sessions (old access token → 401); PIN reset forces re-login.
- Reconciliation over a fixture: no drift; injected projection corruption → exception row + drift metric.
- Outbox relay restarts mid-batch → no lost events (jobs re-enqueued or marked retryable).

**E2E (full stack):** the PRD §22 acceptance scenarios for auth, transfers, requests, history, notifications, security — run as one scripted pass.

**Security:**
- No `pin`/`token`/`cookie` in any log output (assert on captured logs).
- Rate limit triggers return `429` + `Retry-After`; PIN brute force locks at 5; Redis-down PIN path still locks (DB fallback).
- CSRF/origin checks reject forged state-changing requests.
