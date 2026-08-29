# IMPLEMENTATION PART 3 — Core Financial Domain

> **Demo Digital Wallet** — Backend & API Build Plan
> Part 3 of 4. The money engine: double-entry wallet/ledger service, deterministic row locking, idempotent transfers, money requests with a strict state machine, user search, and cursor-paginated transaction history. This part carries the project's hardest correctness requirements (PRD §9, §11, §12).

---

## 3.1 Goal & Scope

**Goal:** Users can send and request money safely, with every financial movement atomic, balanced, idempotent, and audited — and every concurrent double-spend / balance / state race provably prevented.

**In scope**
- Wallet & ledger domain service on the double-entry model (WALLET_LIABILITY + DEMO_FUNDING_EQUITY accounts).
- Deterministic row locking: lock `money_requests` row first (when settling a request), then wallet rows via raw SQL `SELECT … FOR UPDATE` in **ascending wallet id** order (PRD §11.1).
- Idempotency service (claim / complete / replay / conflict) scoped to `(user_id, operation, key)` with SHA-256 request fingerprints (PRD §12).
- `POST /transfers` implementing the full 12-step atomic transfer procedure (PRD §9.2).
- `GET /wallet/balance`, `GET /users/search?email=`.
- Money requests: create / list / detail / accept / decline / cancel + **lazy 7-day expiry** (PRD §8.3).
- `GET /transactions` + `GET /transactions/:transactionId` with cursor pagination, filters, and search (PRD §14.5).
- Financial invariant, concurrency, and idempotency tests (PRD §19.2 critical scenarios).

**Out of scope (Part 4):** outbox relay worker, BullMQ consumers, notifications API/SSE, PIN change/reset, reconciliation, audit/metrics dashboards, security hardening.

---

## 3.2 Roadmap (steps in dependency order)

1. **Ledger primitives** (`packages/domain/src/ledger`): `AccountCode` enum (WALLET_LIABILITY, DEMO_FUNDING_EQUITY, etc.), `postEntries(tx, …)` that asserts balanced entries (sum debits == sum credits, both non-zero), `createFinancialTransaction` with unique `reference` (`TXN-<ULID>`), append-only entry inserts.
2. **Wallet service** (`packages/domain/src/wallet`): `getByUserId`, `lockWalletsInAscendingIdOrder(tx, userIds)` via raw SQL `SELECT id FROM wallets WHERE user_id IN (…) ORDER BY id FOR UPDATE`, `assertSufficientBalance` post-lock re-validation, `updateBalances` inside the same tx.
3. **Idempotency service** (`packages/domain/src/idempotency`): `claimIdempotency(tx, {userId, operation, key, fingerprint, requestHash})` → inserts `PROCESSING` row (unique on `(user_id, operation, key)`); `completeIdempotency(tx, id, responseJson, status)`; `readIdempotency` for replay; fingerprint mismatch → `409 IDEMPOTENCY_CONFLICT`; concurrent active row → `409 IDEMPOTENCY_IN_PROGRESS`. Retention: keep completed rows ≥ 24 h, then expire (PRD §12.2).
4. **Transfer service** (`packages/domain/src/transfer`) — the atomic procedure (see §3.6.2).
5. **Money request service** (`packages/domain/src/money-request`): create (`REQ-<ULID>`), conditional state transitions (`UPDATE … WHERE status='PENDING'`), lazy expiry, accept orchestration that reuses the transfer procedure inside the same transaction.
6. **History service** (`packages/domain/src/history`): cursor pagination on `(created_at, id)`, filters (direction/type/date-range), search (reference, note, counterparty email), transaction detail with entries.
7. **REST routes** (`apps/api/src/routes`): `wallet.ts`, `users.ts`, `transfers.ts`, `transactions.ts`, `money-requests.ts`; mount in `routes/index.ts`.
8. **Validation schemas** (`packages/validation`): transfer, search, money-request, accept/decline/cancel, transaction query.
9. **Rate limits (Part 3 subset)**: transfers 10/min + 100/day per user; money-request creates 10/hour per sender/recipient pair; searches 30/min per user; idempotency keys 200/day. All `429 RATE_LIMITED`.
10. **Financial tests**: invariant, concurrency, idempotency scenarios from PRD §19.2.

---

## 3.3 Deliverables / Files

| Path | Purpose |
| --- | --- |
| `packages/domain/src/ledger/accounts.ts` (new) | Account code enum + helper to resolve ledger accounts by owner |
| `packages/domain/src/ledger/ledger.service.ts` (new) | Balanced posting, tx grouping, append-only entries, reference generation |
| `packages/domain/src/wallet/wallet.service.ts` (new) | Wallet read/lock/balance update (`FOR UPDATE` ascending id) |
| `packages/domain/src/idempotency/idempotency.service.ts` (new) | Claim/complete/replay/conflict; fingerprint from `packages/utils` |
| `packages/domain/src/transfer/transfer.service.ts` (new) | 12-step atomic transfer (PRD §9.2) |
| `packages/domain/src/money-request/money-request.service.ts` (new) | State machine, lazy expiry, accept→transfer integration |
| `packages/domain/src/history/history.service.ts` (new) | Cursor queries for transactions list/detail |
| `packages/domain/src/index.ts` | Export services |
| `apps/api/src/routes/wallet.ts` (new) | `GET /wallet/balance` |
| `apps/api/src/routes/users.ts` (new) | `GET /users/search` |
| `apps/api/src/routes/transfers.ts` (new) | `POST /transfers` |
| `apps/api/src/routes/transactions.ts` (new) | `GET /transactions`, `GET /transactions/:transactionId` |
| `apps/api/src/routes/money-requests.ts` (new) | Create/list/detail/accept/decline/cancel |
| `apps/api/src/routes/index.ts` | Mount new routers (auth already mounted) |
| `packages/validation/src/wallet.ts` (new) | search query, balance (none) |
| `packages/validation/src/transfers.ts` (new) | create transfer schema (recipientEmail, amount, note) |
| `packages/validation/src/money-requests.ts` (new) | create/accept/decline/cancel + query schemas |
| `packages/validation/src/transactions.ts` (new) | list filters + cursor schema |
| `apps/api/src/middleware/rate-limit.ts` | Add transfer/search/money-request limits |

---

## 3.4 API Specification (Part 3 endpoints)

All endpoints under `/api/v1`, authenticated (`requireAuth`), all responses in the standard envelope `{ data, meta: { requestId } }`. Money amounts are **decimal strings (poisha)**; balances are `bigint`-safe strings.

### `GET /api/v1/wallet/balance`
- **Auth:** active user. **Body:** none.
- **Response 200:**
```json
{ "data": { "availableBalancePoisha": "9870000", "currency": "BDT",
            "ledgerAccountId": "...", "updatedAt": "..." },
  "meta": { "requestId": "req_..." } }
```
- Balance read from `wallets.available_balance_poisha` (projection). No locks needed for read.

### `GET /api/v1/users/search?email=<prefix>`
- **Auth:** active user. **Query:** `email` (partial, case-insensitive). **Rate limit:** 30/min/user.
- **Response 200:** array of matches (id, name, email, avatarUrl) — **never** balances or status details of others.
- **Errors:** `400 VALIDATION_ERROR` (bad/empty email), `404 NOT_FOUND` (no match) — or 200 empty array (pick one; documented decision: return 200 empty array for no matches).

### `POST /api/v1/transfers`
- **Auth:** active user. **Header:** `Idempotency-Key` **required**.
- **Body:** `{ "recipientEmail": "b@example.com", "amount": "5000", "note": "lunch" }` (amount in poisha string; note ≤ 280 chars, optional).
- **Behavior (single transaction, PRD §9.2):** see §3.6.2. Returns original response on replay.
- **Response 201:**
```json
{ "data": { "transactionId": "...", "reference": "TXN-...", "status": "COMPLETED",
            "direction": "OUTGOING", "amountPoisha": "5000", "note": "lunch",
            "senderBalancePoisha": "9865000", "createdAt": "..." },
  "meta": { "requestId": "req_..." } }
```
- **Errors:** `400 VALIDATION_ERROR`, `404 RECIPIENT_NOT_FOUND`, `409 IDEMPOTENCY_CONFLICT`, `409 IDEMPOTENCY_IN_PROGRESS`, `422 INSUFFICIENT_FUNDS`, `422 SELF_TRANSFER`, `429 RATE_LIMITED`.

### `GET /api/v1/transactions`
- **Auth:** active user. **Query:** `cursor`, `limit` (≤100, default 20), `direction` (`INCOMING|OUTGOING`), `type` (`TRANSFER|MONEY_REQUEST_PAYMENT|…`), `from`/`to` (ISO dates), `search` (reference/note/counterparty email).
- **Behavior:** cursor = base64 of `{ created_at, id }` from last item; ordering `(created_at DESC, id DESC)`.
- **Response 200 (paginated envelope):**
```json
{ "data": { "items": [ { "transactionId": "...", "reference": "TXN-...", "type": "TRANSFER",
             "direction": "INCOMING", "amountPoisha": "5000", "counterpartyName": "A",
             "counterpartyEmail": "a@example.com", "note": "lunch", "createdAt": "..." } ],
            "nextCursor": "base64...", "hasMore": false },
  "meta": { "requestId": "req_..." } }
```
- **Errors:** `400 VALIDATION_ERROR` (bad filters/cursor).

### `GET /api/v1/transactions/:transactionId`
- **Auth:** active user (must be sender or recipient).
- **Response 200:** transaction + both ledger entries:
```json
{ "data": { "transactionId": "...", "reference": "TXN-...", "type": "TRANSFER",
            "status": "COMPLETED", "amountPoisha": "5000", "note": "lunch",
            "sender": { "userId": "...", "name": "A" },
            "recipient": { "userId": "...", "name": "B" },
            "entries": [ { "accountCode": "WALLET_LIABILITY", "side": "DEBIT", "amountPoisha": "5000" },
                         { "accountCode": "WALLET_LIABILITY", "side": "CREDIT", "amountPoisha": "5000" } ],
            "createdAt": "..." },
  "meta": { "requestId": "req_..." } }
```
- **Errors:** `404 NOT_FOUND` (or 403 when not a party — documented decision: 404 to avoid leaking existence).

### `POST /api/v1/money-requests`
- **Auth:** active user. **Body:** `{ "recipientEmail": "b@example.com", "amount": "2000", "note": "taxi" }`.
- **Behavior:** creates PENDING request (`REQ-<ULID>`), expiry = now + 7 days; inserts audit + outbox rows (Part 4 consumes). Rate limit: 10/hour per (requester, recipient) pair.
- **Response 201:**
```json
{ "data": { "requestId": "...", "reference": "REQ-...", "status": "PENDING",
            "amountPoisha": "2000", "note": "taxi", "requester": { "id": "...", "name": "A" },
            "recipient": { "id": "...", "name": "B" }, "expiresAt": "...", "createdAt": "..." },
  "meta": { "requestId": "req_..." } }
```
- **Errors:** `400 VALIDATION_ERROR`, `404 RECIPIENT_NOT_FOUND`, `422 SELF_REQUEST`, `429 RATE_LIMITED`.

### `GET /api/v1/money-requests`
- **Auth:** active user. **Query:** `status` (PENDING/ACCEPTED/DECLINED/CANCELLED/EXPIRED), `direction` (`SENT|RECEIVED`), `cursor`, `limit`.
- **Behavior:** **lazy expiry** — before returning, run `UPDATE money_requests SET status='EXPIRED' WHERE status='PENDING' AND expires_at <= now()` for rows in scope (or on-demand per row when read).
- **Response 200:** paginated envelope of request summaries.

### `GET /api/v1/money-requests/:requestId`
- **Auth:** active user (requester or recipient).
- **Behavior:** applies lazy expiry to this row first; returns full request incl. current status.
- **Errors:** `404 NOT_FOUND`.

### `POST /api/v1/money-requests/:requestId/accept`
- **Auth:** active user who is the **recipient (payer)**.
- **Header:** `Idempotency-Key` **required** (money movement).
- **Body:** `{ "pin": "123789" }`.
- **Behavior:** verify payer PIN (constant-time; failure lockout per Part 2), then run the transfer procedure for **exactly** `amountPoisha` from payer → requester, marking the request `ACCEPTED` in the same transaction (conditional `WHERE status='PENDING'`). All-or-nothing: no transfer without ACCEPTED, no ACCEPTED without balanced transfer.
- **Response 200:** same shape as transfer + `{ "requestId": "...", "moneyRequestStatus": "ACCEPTED" }`.
- **Errors:** `400 VALIDATION_ERROR`, `403 PIN_LOCKED`, `409 IDEMPOTENCY_CONFLICT`/`IDEMPOTENCY_IN_PROGRESS`, `409 STATE_CONFLICT` (not PENDING — return current status), `422 INSUFFICIENT_FUNDS`, `422 INVALID_PIN`.

### `POST /api/v1/money-requests/:requestId/decline`
- **Auth:** active user who is the **recipient (payer)**.
- **Body:** none (or optional `reason` ≤ 140). Conditional `PENDING → DECLINED`.
- **Response 200:** `{ data: { requestId, status: "DECLINED" } }`.
- **Errors:** `409 STATE_CONFLICT` if not PENDING (idempotent for already-DECLINED → replay 200).

### `POST /api/v1/money-requests/:requestId/cancel`
- **Auth:** active user who is the **requester**.
- **Body:** none. Conditional `PENDING → CANCELLED`.
- **Response 200:** `{ data: { requestId, status: "CANCELLED" } }`.
- **Errors:** `403 FORBIDDEN` (not requester), `409 STATE_CONFLICT`.

---

## 3.5 Validation Schemas (Part 3)

### Create transfer (`packages/validation/src/transfers.ts`)
```ts
export const createTransferSchema = z.object({
  recipientEmail: emailSchema,                 // normalized lowercase
  amount: moneyStringSchema,                   // ^[0-9]+$, ≤ MAX_OPERATION_AMOUNT_POISHA
  note: noteSchema,                            // optional, ≤ 280, trimmed
}).refine((v) => BigInt(v.amount) >= MIN_AMOUNT_POISHA, 'amount must be positive');
```
- `MIN_AMOUNT_POISHA = 1n`, `MAX_OPERATION_AMOUNT_POISHA = 10_000_000n` (Part 1 constants).
- Recipient resolved by normalized email at service layer; `SELF_TRANSFER` rejected.

### Accept / decline / cancel (`packages/validation/src/money-requests.ts`)
```ts
export const acceptMoneyRequestSchema = z.object({ pin: pinSchema });
export const declineMoneyRequestSchema = z.object({ reason: z.string().trim().max(140).optional() });
// cancel: no body
export const listMoneyRequestsQuerySchema = z.object({
  status: z.enum(['PENDING','ACCEPTED','DECLINED','CANCELLED','EXPIRED']).optional(),
  direction: z.enum(['SENT','RECEIVED']).optional(),
  cursor: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
```

### Transactions query (`packages/validation/src/transactions.ts`)
```ts
export const listTransactionsQuerySchema = z.object({
  cursor: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  direction: z.enum(['INCOMING','OUTGOING']).optional(),
  type: z.enum(['TRANSFER','MONEY_REQUEST_PAYMENT']).optional(),
  from: z.iso.datetime().optional(),           // inclusive
  to: z.iso.datetime().optional(),             // inclusive
  search: z.string().trim().max(120).optional(),
});
```

### User search (`packages/validation/src/wallet.ts`)
```ts
export const userSearchQuerySchema = z.object({
  email: emailSchema.transform((v) => v.toLowerCase()),
});
```

---

## 3.6 Backend Logic (Part 3)

### 3.6.1 Ledger rules (PRD §10)
- Two account types in play: `WALLET_LIABILITY` (one per user, created in Part 2) and `DEMO_FUNDING_EQUITY` (platform). `financial_transactions` groups exactly two `ledger_entries` for transfers/payments (debit + credit), possibly more for future types.
- **Balanced posting invariant:** within a transaction, `SUM(debits) == SUM(credits)` and `SUM > 0`; enforced by the DB deferred trigger `enforce_balanced_financial_transaction` and by `postEntries` pre-assertion.
- Entries are append-only (DB trigger rejects UPDATE/DELETE); `financial_transactions` reference is unique (`TXN-…`).
- `wallets.available_balance_poisha` is a **materialized projection** updated in the same tx; the ledger remains the audit truth.

### 3.6.2 Atomic transfer procedure (PRD §9.2) — inside ONE DB transaction
1. **Idempotency claim**: `INSERT … (user_id, 'TRANSFER', key, status=PROCESSING, fingerprint)`; on unique violation → replay completed or `409` (see §3.6.3).
2. **Resolve recipient** by normalized email; lock nothing yet.
3. **Self-transfer check** → `422 SELF_TRANSFER`.
4. If settling a money request: **lock the `money_requests` row first** (`SELECT … FOR UPDATE`) and re-assert `status='PENDING'` → else `409 STATE_CONFLICT`.
5. **Lock wallets deterministically**: `SELECT id, available_balance_poisha FROM wallets WHERE user_id IN (sender, recipient) ORDER BY id FOR UPDATE` (raw SQL — ascending id avoids deadlock; PRD §11.1).
6. **Re-validate balance after lock**: `sender.balance >= amount` else `422 INSUFFICIENT_FUNDS` (rolled back).
7. Generate `TXN-<ULID>` reference.
8. `INSERT financial_transactions` (type `TRANSFER` or `MONEY_REQUEST_PAYMENT`, status `COMPLETED`, sender/recipient/amount/note/reference).
9. `INSERT` 2 ledger entries (debit sender WALLET_LIABILITY, credit recipient WALLET_LIABILITY) — balanced.
10. `UPDATE wallets` balances (sender −, recipient +) and `updated_at`.
11. `INSERT` audit row; `INSERT` outbox event `TRANSFER_COMPLETED` (Part 4 consumes); if request payment → `UPDATE money_requests SET status='ACCEPTED', accepted_at=now()` (conditional on PENDING).
12. `UPDATE idempotency_keys SET status='COMPLETED', response_json=…`; commit. On deadlock/serialization (`P2034`) → bounded retry via `withTx` (Part 1); on commit failure → `FAILED_RETRYABLE`; on validation/insufficient funds → `FAILED_FINAL` with error payload.
- **Failure handling (PRD §9.4):** nothing partial ever commits — all rows inside one tx; reversals only ever needed for genuine double-posted bugs and go through audit + reconciliation (Part 4), never silent.

### 3.6.3 Idempotency service (PRD §12)
- Scope: `(user_id, operation, key)`; operations: `TRANSFER`, `MONEY_REQUEST_PAYMENT` (accept), `PIN_SETUP` (Part 2).
- Fingerprint: SHA-256 over canonical `{operation, route, senderId, recipientId|requestId, currency, amountPoisha, note}` (Part 1 util; **never includes PIN**).
- States: `PROCESSING → COMPLETED | FAILED_RETRYABLE | FAILED_FINAL`.
- Behavior:
  - Same key + same fingerprint + `COMPLETED` → **replay stored response** (200/201 as originally returned).
  - Same key + same fingerprint + `PROCESSING` → `409 IDEMPOTENCY_IN_PROGRESS` (client should poll).
  - Same key + different fingerprint → `409 IDEMPOTENCY_CONFLICT` (never reveal the other request).
  - Same key + `FAILED_RETRYABLE` → allow retry (reclaim to PROCESSING).
  - Same key + `FAILED_FINAL` → replay the original error.
- Lifecycle: completed rows retained ≥ 24 h; expired by background sweep (Part 4) or lazy cleanup on claim.

### 3.6.4 Money request state machine (PRD §8.3)
- Transitions (all conditional `WHERE status='PENDING'`; terminal states immutable):
  - `PENDING → ACCEPTED` (payer PIN verified; exact amount transferred in same tx)
  - `PENDING → DECLINED` (payer only)
  - `PENDING → CANCELLED` (requester only)
  - `PENDING → EXPIRED` (lazy, on read or on accept attempt, when `expires_at <= now()`; 7-day TTL)
- Accept reuses §3.6.2 with the request row locked first; the request lock serializes concurrent accept/decline/cancel — the second caller sees a non-PENDING state → `409 STATE_CONFLICT` with the current status.
- Request reference: `REQ-<ULID>`; unique index prevents duplicates; pair rate limit 10/hour.

### 3.6.5 History service (PRD §14.5)
- List query filters on `financial_transactions` where `sender_user_id = me OR recipient_user_id = me`; direction/type/date-range/search applied as SQL predicates.
- Cursor = base64 `{created_at ISO, id}`; keyset `WHERE (created_at, id) < (?, ?) ORDER BY created_at DESC, id DESC LIMIT n+1`; `hasMore` from the extra row.
- Search: `reference ILIKE %q% OR note ILIKE %q% OR counterparty email ILIKE %q%`.
- Detail: transaction + its 2 entries; authorize as party; `404 NOT_FOUND` for non-parties.

### 3.6.6 Concurrency & isolation summary
- `withTx` sets `ReadCommitted` (or `RepeatableRead` for history) + statement timeouts; `FOR UPDATE` locks are the arbiter, not optimistic guesses.
- Deadlock avoidance: money-request row (if any) first, then wallets **sorted by id**; never two orders in one codebase.
- All balance reads that feed a mutation happen **after** locks (re-validation); projection writes always in the same tx as ledger.

---

## 3.7 Definition of Done (Part 3)

- [ ] `POST /transfers` completes with 2 balanced entries, both balances updated, `TXN-` reference, audit + outbox rows, idempotency `COMPLETED` — all in one commit.
- [ ] Insufficient funds returns `422 INSUFFICIENT_FUNDS` and commits **nothing** (no partial rows).
- [ ] Replaying a transfer with the same `Idempotency-Key` returns the stored original response and creates **no** second transaction.
- [ ] Same key + different payload → `409 IDEMPOTENCY_CONFLICT`; concurrent same-key → one completes, other `409 IDEMPOTENCY_IN_PROGRESS`.
- [ ] Two concurrent transfers A→B and B→A (or A→B and A→C) never deadlock and never overdraw (verified by test).
- [ ] Money request accept: wrong PIN → `422 INVALID_PIN`/`403 PIN_LOCKED`, no state change; valid PIN → request `ACCEPTED` + balanced transfer of the exact amount.
- [ ] Decline/cancel only from PENDING; second attempt → `409 STATE_CONFLICT` (or idempotent 200 for the same terminal state, per documented choice).
- [ ] PENDING requests older than 7 days read as `EXPIRED`; expired request cannot be accepted.
- [ ] History list/detail return correct filters, cursor pagination with stable ordering, and never leak non-party transactions.
- [ ] User search never exposes others' balances/status; rate-limited 30/min.
- [ ] All money values handled as `bigint`; no `Number` arithmetic anywhere in the money path (lint rule enforced).

---

## 3.8 Tests to add now (PRD §19.2 critical scenarios)

**Unit:**
- Ledger posting: rejects unbalanced entries, rejects zero-sum, generates valid `TXN-`/`REQ-` references.
- Idempotency: fingerprint stability + PIN exclusion; state transitions and replay mapping.
- Money request state machine: every allowed/denied transition, lazy expiry, terminal-state immutability.
- Cursor encode/decode round-trip; pagination edge (empty page, exact page boundary, filters).

**Integration (real PostgreSQL):**
- Transfer happy path; insufficient funds; recipient not found; self-transfer; note bounds; exact amount `1` poisha; max amount `10_000_000` poisha.
- Concurrent transfers (same sender, different recipients; A→B and B→A simultaneously) → no deadlock, no lost update, invariant `sum(balances) == DEMO_FUNDING_EQUITY balance` (in a fresh DB).
- Idempotency: replay, conflict, in-progress, retryable-after-failure.
- Money requests: accept/decline/cancel happy paths; expired request rejection; concurrent accept vs decline → exactly one wins, other `409 STATE_CONFLICT`; accept with wrong PIN leaves state PENDING.
- History: cursor stability across inserts (new rows don't break pagination), filters, search, non-party access → 404.

**Invariant checks (asserted in tests):**
- Every `financial_transactions` row has balanced entries (query the deferred trigger outcome).
- `ledger_entries` immutable (UPDATE/DELETE rejected).
- After any sequence of transfers/payments: global ledger sum == 0; wallet projection == computed balance from ledger entries.
