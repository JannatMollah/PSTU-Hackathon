# Product Requirements Document: Demo Digital Wallet

| Document field  | Value                                                                                          |
| --------------- | ---------------------------------------------------------------------------------------------- |
| Product         | Demo Digital Wallet and Peer-to-Peer Transfer Platform                                         |
| Document status | Implementation-ready baseline                                                                  |
| Version         | 1.0                                                                                            |
| Currency        | Bangladeshi Taka (`BDT`), stored in poisha                                                     |
| Product type    | Hackathon/demo; no real money, deposits, withdrawals, or cash-out                              |
| Primary stack   | React/Next.js, Tailwind CSS, Shadcn UI, Node.js, Express.js, PostgreSQL, Prisma, Redis, BullMQ |
| Architecture    | TypeScript Turborepo monorepo; modular monolith                                                |

> **Demo disclaimer:** Every balance and transaction in this product is simulated. The UI must prominently state that funds have no monetary value. The accounting and concurrency design nevertheless follows real-world financial integrity principles.

## 1. Executive Summary

The product is a mobile-first digital wallet simulation in which a user authenticates with Google, creates a separate six-digit transaction PIN, receives exactly ৳100,000 in demo funds, and can send or request funds from other registered users by email. Users can see a strongly consistent balance, searchable transaction history, pending requests, and in-app notifications.

Financial correctness is the primary requirement. PostgreSQL is the source of truth. Every movement is represented by an immutable, balanced double-entry ledger and a materialized wallet balance updated in the same database transaction. Transfers use row-level locks, deterministic lock ordering, post-lock balance validation, database-enforced idempotency, and an outbox for reliable asynchronous side effects. Redis improves rate limiting, caching, real-time delivery, and job processing but is never authoritative for money.

The hackathon implementation is a modular monolith rather than microservices: one web application, one stateless API application, one worker process, one PostgreSQL database, and Redis. This keeps delivery practical while preserving boundaries that can evolve toward 10 million users.

### 1.1 Key architectural decisions

| Decision                 | Requirement                                                                                                                         |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Currency storage         | Integer poisha in PostgreSQL `BIGINT`; no floating point or Prisma `Float`                                                          |
| API money format         | Base-10 integer string in poisha, for example `"10050"`; display value may also be returned as `"100.50"`                           |
| Balance source of truth  | Immutable ledger is audit truth; `wallets.available_balance` is the strongly consistent operational/materialized balance            |
| Accounting model         | User wallets are liability accounts; platform demo-funding is an equity account; debit/credit entries use standard accounting sides |
| Financial writes         | PostgreSQL primary only, under one database transaction                                                                             |
| Balance reads            | Primary database for post-write and confirmation flows; optional short-lived cache/read replica only for non-critical display later |
| Authentication           | Google OpenID Connect (OIDC), followed by application access/refresh session tokens                                                 |
| Transaction confirmation | Separate six-digit PIN hashed with Argon2id; never the Google credential or login token                                             |
| Duplicate protection     | User-and-operation-scoped idempotency record plus unique financial reference                                                        |
| Async reliability        | Transactional outbox; BullMQ workers process committed events at least once with idempotent consumers                               |
| Request expiry           | Pending requests expire after 7 days; lazy expiry on access plus scheduled expiry worker                                            |
| PIN reset                | Re-authenticate with Google, revoke sessions, set a new PIN; no PIN recovery or disclosure                                          |

## 2. Problem Statement

Hackathon users need a credible, simple demonstration of peer-to-peer payments without handling real money. A naive implementation that directly increments/decrements balances can duplicate payments, allow concurrent overspending, lose notifications, or create unauditable records. The product must combine a polished demo experience with an implementation that makes partial transfers, duplicated initial credits, negative balances, and unbalanced accounting structurally difficult.

The product addresses these needs by providing:

- Low-friction Google sign-in and email-based discovery.
- A clear demo balance and transfer/request workflow.
- A separate transaction-confirmation factor.
- Atomic, concurrency-safe financial operations.
- An immutable audit trail and reconciliation capability.
- A practical architecture that can be demonstrated now and scaled later.

## 3. Product Goals

### 3.1 Goals

1. Allow a new user to complete Google authentication, create a transaction PIN, and receive exactly ৳100,000 within two minutes.
2. Allow users to send demo funds safely by registered email with immediate balance/history updates.
3. Support end-to-end money requests: creation, pending view, acceptance with PIN, decline, cancellation, and expiry.
4. Guarantee all committed money movements are atomic, idempotent, non-negative, balanced, and auditable.
5. Provide understandable transaction history and timely in-app notifications.
6. Deliver a mobile-first hackathon demo using the specified stack without unnecessary microservices.
7. Establish a credible evolution path toward 10 million users.

### 3.2 Success metrics

- 100% of committed financial transactions have balanced ledger entries.
- 0 duplicate transfers for repeated requests with the same idempotency key.
- 0 negative user wallet balances under concurrency tests.
- 100% of activated users have exactly one initial funding transaction.
- At least 99% successful API requests during the demo, excluding intentional validation failures.
- Dashboard balance endpoint p95 under 300 ms and transfer endpoint p95 under 800 ms in the expected hackathon environment, excluding network latency and cold starts.
- Notification appears in the recipient UI within 3 seconds after commit under normal worker operation; delayed notification must never invalidate a committed transfer.

### 3.3 Non-goals

- Real-money custody, bank/mobile-financial-service integration, deposits, withdrawals, cash-out, fees, exchange rates, chargebacks, or KYC/AML certification.
- Merchant payments, cards, scheduled payments, multi-currency wallets, or offline transfers.
- A production-compliant regulated fintech launch.
- Microservice decomposition for the MVP.

## 4. Target Users

- **Hackathon participant/demo user:** registers quickly, explores the wallet, transfers funds, and responds to requests.
- **Evaluator/judge:** needs a reliable and visually understandable demonstration of both the product and its financial architecture.
- **Developer/operator:** monitors jobs and reconciliation output and can diagnose a transaction by reference without reading sensitive data.

Assumptions: users have a Google account and internet access; each MVP user has one BDT wallet; email identity is supplied and verified by Google.

## 5. User Roles

### 5.1 End user

Can access only their own wallet, transactions, requests, notifications, profile, and security actions. Can search the minimal public identity of another active user by exact email.

### 5.2 System actor

Owns platform accounts, posts the initial demo funding, expires requests, publishes outbox events, sends notifications, and performs reconciliation. It has no interactive login.

### 5.3 Operator/admin (future or development-only)

Can view health, reconciliation exceptions, audit events, and redacted transaction diagnostics. The MVP must not expose a broad admin mutation API. Operators cannot edit ledger entries or balances directly.

## 6. Core Features

### 6.1 Google authentication and registration

- Use Google OIDC Authorization Code flow with PKCE and validate issuer, audience/client ID, signature, expiry, nonce, and state.
- Trust the Google email only when `email_verified=true`.
- Normalize email for lookup by trimming and lowercasing. Preserve the display email if desired, but uniqueness is enforced on normalized email.
- Identify the external account primarily by Google `sub`; store provider and provider subject under a unique constraint. Email remains the transfer address and must also be unique.
- A first-time Google identity creates a `PENDING_PIN` user, provider identity, one BDT wallet/account, and an application onboarding session. It does not yet issue a fully privileged application session.
- The user creates and confirms a six-digit PIN. Successful PIN setup and initial funding occur atomically; the user becomes `ACTIVE` only after both complete.
- Returning active users receive normal application tokens and are routed to the dashboard. Returning `PENDING_PIN` users resume PIN setup and must not receive another funding transaction.
- Suspended/closed users cannot log in or transact and receive an appropriate generic error.

### 6.2 Transaction PIN

- Exactly six ASCII digits (`^[0-9]{6}$`), entered twice during setup/change.
- Reject trivial PINs: all digits identical (`000000`, `111111`), sequential ascending/descending (`123456`, `654321`), and optionally a maintained denylist. The UI explains the rule without exposing security internals.
- Hash with Argon2id using a unique salt and server-side pepper from a secret manager/environment variable. Store only the encoded hash, algorithm/version metadata, timestamps, and failed/locked state. Never log or persist the plaintext PIN.
- PIN verification is required for send money, accepting a money request, and changing the PIN. Setup requires the restricted onboarding session. Reset requires a recent Google re-authentication rather than the old PIN.
- PIN change: verify current PIN, verify new PIN/confirmation and policy, replace hash, increment `pin_version`, revoke other sessions, and audit the action.
- PIN reset: complete Google OIDC again with `prompt=login` or equivalent recent authentication, issue a short-lived single-use reset token, set a new PIN, increment `pin_version`, revoke all existing sessions, and audit. No forgotten PIN can be emailed or displayed.
- Five failed PIN attempts in 15 minutes lock financial confirmation for 30 minutes. Counters are enforced with Redis for speed and durable `pin_locked_until`/audit updates at lock threshold. A successful verification clears the active failure counter. Limits are per user and additionally per IP/device signal.

### 6.3 Balance

- Dashboard shows available balance in BDT and a “Demo funds” label.
- `wallets.available_balance` is updated under lock in the same primary-database transaction as ledger entries and is used for authorization and strong reads.
- The immutable ledger is the audit/reconciliation truth. `available_balance` is a materialized projection, not an independently editable field.
- The MVP has no pending/held balance; therefore available and current balance are equal. The schema may include `pending_balance=0` only if a concrete feature uses it.
- Financial confirmation responses include the committed resulting balance. The web client updates that value immediately, invalidates balance/history queries, and may receive subsequent Server-Sent Events (SSE) invalidations.
- MVP balance reads go to the primary and are not cached. At scale, a cache may store versioned derived display balances for 5-15 seconds, but transaction authorization always locks and reads the primary row. Cache is invalidated only after commit via outbox; stale cache can affect display, never spending.

### 6.4 Send money

- Search an active recipient by exact normalized email.
- Enter a positive amount and optional note, review sender/recipient/amount, then enter PIN.
- Validate recipient existence/status, non-self transfer, currency, amount bounds, sufficient post-lock balance, PIN, rate limits, and idempotency.
- Success debits the sender liability account, credits the recipient liability account, changes both materialized balances, creates the financial transaction and two ledger entries, and writes outbox events in one database transaction.
- Both parties see one transaction with their own direction and receive suitable notifications. The sender may receive an in-app success event; the recipient receives a “money received” notification.
- Failure rolls back all financial changes. A wrong PIN or validation error creates no financial transaction/ledger entry.

### 6.5 Request money

- A requester selects an active non-self user by exact email, enters a positive amount and optional note, and creates a request. No PIN is required because no money moves.
- The payer sees incoming pending requests. The requester sees outgoing requests and may cancel a pending request.
- Accept requires the payer's PIN and idempotency key. The payer sends the exact requested amount to the requester under the same transfer, lock, ledger, and outbox rules.
- Decline/cancel requires no PIN and moves no money. Conditional status updates prevent races.
- Requests expire seven days after creation. An expiry job marks overdue pending rows `EXPIRED`; all mutation endpoints also treat `PENDING` rows past `expires_at` as expired atomically.

### 6.6 Transaction history

- Cursor pagination is required; default 20 and maximum 100 items. Cursor is based on `(created_at, id)` for stable ordering.
- Filter by `from`, `to`, `minAmountPoisha`, `maxAmountPoisha`, transaction type, and user-relative category (`SENT`, `RECEIVED`, `REQUEST_PAYMENT`).
- Search exact or prefix-matched transaction reference and normalized counterparty email/name. MVP search can use PostgreSQL indexes/trigram; never query replicas where read-your-write is required immediately after a transfer.
- Sort `newest` or `oldest`. A deterministic ID tie-breaker is mandatory.
- Each item shows reference, amount, user-relative direction, sender and recipient minimal identities, date/time, status, note, and request context where applicable.

### 6.7 Notifications

- Persistent in-app list with unread count, individual mark-read, and mark-all-read.
- Types: `MONEY_SENT`, `MONEY_RECEIVED`, `MONEY_REQUESTED`, `REQUEST_ACCEPTED`, `REQUEST_DECLINED`, `REQUEST_CANCELLED`, `REQUEST_EXPIRED`, and `TRANSFER_FAILED` where a durable user-facing failure is appropriate.
- Notifications are produced asynchronously from committed outbox events. Consumers are idempotent so retries do not duplicate rows.
- SSE is recommended for MVP real-time delivery because updates are server-to-client only and operationally simpler than WebSockets. Polling every 15-30 seconds is an acceptable fallback.

## 7. Detailed User Flows

### 7.1 First-time registration

1. User selects **Continue with Google**.
2. Web application starts Google Authorization Code + PKCE with state and nonce.
3. API exchanges/validates the callback and confirms verified email.
4. API transaction upserts the provider identity/user by Google subject and normalized email, creates a BDT wallet if absent, and returns a short-lived restricted onboarding token.
5. If the email belongs to a different Google subject, login stops with a safe account-conflict response; accounts are not silently linked.
6. User enters and confirms a compliant six-digit PIN.
7. API verifies the onboarding token and performs one serializable/locked transaction: conditionally stores PIN hash, creates the initial funding financial transaction, posts debit/credit ledger entries, credits `10,000,000` poisha, marks user `ACTIVE`, and inserts outbox/audit events.
8. Database uniqueness on the initial funding reference/user ensures retries cannot fund twice.
9. API issues normal access/refresh tokens and returns onboarding completion with ৳100,000.00.
10. UI opens the dashboard and clearly labels the amount as demo currency.

If any step after Google authentication fails, the user remains `PENDING_PIN`; no partially funded active account exists. Retrying setup is safe through its idempotency and uniqueness constraints.

### 7.2 Returning login

1. User authenticates with Google using the same secure flow.
2. API validates Google claims and resolves `(provider, provider_subject)`.
3. `ACTIVE` users receive a new app session; `PENDING_PIN` users receive only an onboarding session; blocked users are rejected.
4. Login never posts funding. The initial-funding unique constraint remains a defense in depth.

### 7.3 Send money

1. User enters an email; search returns only minimal active-user data.
2. User enters amount in taka. Client parses at most two decimal places and converts exactly to poisha; no binary floating-point arithmetic is used.
3. User optionally enters a note of up to 280 characters and sees a review screen.
4. Client generates a UUID idempotency key, retains it for retries of this exact submission, and collects PIN.
5. API validates shape/rate limits, claims the idempotency key, verifies PIN, and runs the atomic transfer procedure.
6. API returns the original success for a matching retry, or `IDEMPOTENCY_CONFLICT` if the same key carries a different fingerprint.
7. UI shows the reference/resulting balance and refreshes history. The recipient is notified asynchronously after commit.

### 7.4 Create and resolve money request

1. Requester searches payer email, enters amount/note, and submits.
2. API validates and creates `PENDING` request with `expires_at = created_at + 7 days`, audit row, and outbox event.
3. Payer opens incoming requests and selects Accept or Decline.
4. On Accept, UI shows exact payer/requester/amount and asks for PIN. Client sends an idempotency key.
5. API locks the money request, marks it expired if overdue, ensures payer ownership and `PENDING`, then executes payment while locking wallet rows in deterministic order.
6. The financial transaction references the request; request becomes `ACCEPTED` in the same commit. It stores `accepted_transaction_id` and resolution timestamps.
7. On Decline, API conditionally changes `PENDING` to `DECLINED`; no wallet or ledger row changes.
8. The requester may similarly change their own `PENDING` request to `CANCELLED`.
9. Once terminal, the request cannot transition again. Concurrent accept/decline/cancel operations yield exactly one winner; others return the current state or `REQUEST_NOT_PENDING`.

### 7.5 PIN change and reset

1. Change requires authenticated session, current PIN, new PIN, and confirmation.
2. Reset begins a fresh Google re-authentication and returns a single-use token valid for 10 minutes.
3. Successful change/reset updates the hash/version, revokes appropriate refresh sessions, records an audit event, and sends a security notification.
4. PIN operations never reveal whether a candidate was close or expose the stored hash.

## 8. Functional Requirements

### 8.1 Requirement catalogue

| ID       | Requirement                                                                                                           |
| -------- | --------------------------------------------------------------------------------------------------------------------- |
| AUTH-01  | Users shall register and log in only through validated Google OIDC for the MVP.                                       |
| AUTH-02  | Normalized email and Google provider identity shall each be unique.                                                   |
| AUTH-03  | A new user shall remain transaction-ineligible until PIN setup and initial funding commit successfully.               |
| AUTH-04  | Initial funding shall occur exactly once per user through the ledger.                                                 |
| PIN-01   | The system shall hash compliant six-digit transaction PINs and never store or log plaintext.                          |
| PIN-02   | Financial confirmation shall lock after five failed attempts in 15 minutes for 30 minutes.                            |
| PIN-03   | Change shall require current PIN; reset shall require recent Google re-authentication.                                |
| BAL-01   | The API shall return a strongly consistent available balance from the primary database for MVP.                       |
| BAL-02   | Materialized balance and ledger entries shall update in the same database transaction.                                |
| PAY-01   | A user shall send positive BDT amounts to another active registered user by email.                                    |
| PAY-02   | Every money movement shall be atomic, idempotent, double-entry, and concurrency-safe.                                 |
| PAY-03   | No committed operation may make a user wallet negative.                                                               |
| REQ-01   | Users shall create, list, accept, decline, and cancel requests according to ownership.                                |
| REQ-02   | Requests shall support `PENDING`, `ACCEPTED`, `DECLINED`, `CANCELLED`, and `EXPIRED`.                                 |
| REQ-03   | Accepted requests shall use the exact requested amount and link one unique financial transaction.                     |
| HIST-01  | Users shall see only transactions involving their wallet with pagination, filters, search, and sort.                  |
| NOTIF-01 | Users shall list and mark their own notifications read and see an unread count.                                       |
| OPS-01   | The system shall reconcile ledger balance and materialized balances on a schedule and flag mismatches.                |
| SEC-01   | All protected actions shall enforce authentication, ownership/authorization, validation, and rate limits server-side. |

### 8.2 Money and input rules

- Currency is fixed to `BDT` for MVP.
- Minimum transfer/request is 1 poisha (৳0.01). Recommended MVP per-operation maximum is `10,000,000` poisha (৳100,000.00); configure this server-side. Sufficient balance still applies.
- PostgreSQL stores amounts as signed `BIGINT` where a signed balance is necessary and positive `BIGINT` with `CHECK (amount > 0)` for transaction/entry magnitude. Prisma maps these to `BigInt`.
- JSON APIs represent all poisha fields as decimal strings to avoid JavaScript `Number` precision loss. Shared Zod schemas enforce `/^[0-9]+$/`, convert to `bigint` inside the server, and enforce bounds.
- Frontend accepts a decimal taka string with up to two fractional digits and converts it with string/decimal-safe logic. It formats using `Intl.NumberFormat('en-BD', { style: 'currency', currency: 'BDT' })` or equivalent, never by arithmetic on floats.
- Notes are optional, trimmed, plain text, maximum 280 Unicode characters, escaped on output, and never interpreted as HTML.
- Store timestamps as UTC `TIMESTAMPTZ`; display in the user's/browser's local timezone with an explicit timezone where useful.

### 8.3 Money request state machine

| Current   | Action/condition                    | Next        | Actor                         | Money movement  |
| --------- | ----------------------------------- | ----------- | ----------------------------- | --------------- |
| None      | Create valid request                | `PENDING`   | Requester                     | No              |
| `PENDING` | Accept before expiry with valid PIN | `ACCEPTED`  | Payer                         | Yes, atomically |
| `PENDING` | Decline before expiry               | `DECLINED`  | Payer                         | No              |
| `PENDING` | Cancel before expiry                | `CANCELLED` | Requester                     | No              |
| `PENDING` | `expires_at <= now()`               | `EXPIRED`   | System or lazy endpoint logic | No              |

All states other than `PENDING` are terminal. Acceptance failure due to insufficient funds or invalid PIN leaves the request `PENDING` unless it became expired. There is no partial or reopened state. A duplicate acceptance with the same idempotency key returns its original result; a later unrelated acceptance attempt returns current terminal state.

### 8.4 Reliability, observability, and operations

- Use a standard error envelope and correlation/request ID. Do not expose stack traces or database details.
- Structured JSON logs include request ID, actor ID, operation, outcome, latency, and transaction reference when available; they exclude tokens, PINs, hashes, cookies, full Google claims, and sensitive request bodies.
- Metrics include request count/latency/error rate, DB pool/lock waits/deadlocks, transfer outcomes, idempotency replays/conflicts, PIN locks, outbox lag/failures, BullMQ retries/dead letters, notification latency, and reconciliation mismatches.
- Health endpoints distinguish process liveness from readiness for PostgreSQL/Redis. Redis failure should degrade rate-limited/non-financial functions safely; financial correctness remains in PostgreSQL. If required controls cannot be enforced, fail closed for PIN/transfer actions.
- API routes are versioned under `/api/v1`; backward-incompatible changes require `/v2` or a documented migration.
- Prisma migrations are committed, reviewed, tested on a copy/staging database, deployed with expand/migrate/contract steps, and never replaced by `db push` in production.

## 9. Financial Transaction Architecture

### 9.1 Source of truth and invariants

PostgreSQL primary is authoritative. The ledger is the immutable accounting record; the wallet balance is a transactionally maintained projection optimized for authorization and reads.

The following invariants are mandatory:

1. For every `POSTED` financial transaction, total debit amount equals total credit amount.
2. Every transfer has exactly one debit entry for the payer wallet and one credit entry for the recipient wallet in MVP.
3. Every initial funding has exactly one debit to platform demo-funding equity and one credit to the user's wallet liability account.
4. A user wallet's materialized balance equals ledger credits minus ledger debits for that account under the selected liability convention.
5. `wallets.available_balance >= 0` for user wallets.
6. Ledger entries are append-only and cannot be updated or deleted by application roles.
7. A posted transaction is immutable. Corrections use linked reversal transactions.
8. A user receives at most one initial funding transaction.
9. An accepted request links exactly one posted payment transaction, and one payment transaction can settle at most one request.
10. Redis, API memory, and read replicas never authorize spending.

### 9.2 Atomic transfer procedure

The API performs the following as one PostgreSQL transaction on the primary:

1. Validate authentication, request shape, amount bounds, recipient, and coarse rate limits before opening the DB transaction.
2. Claim/load the idempotency record and verify fingerprint semantics.
3. For request payment, lock the `money_requests` row first, verify payer/requester/state/expiry, then continue. All request acceptance paths use this same ordering.
4. Resolve payer and recipient wallet IDs and acquire `SELECT ... FOR UPDATE` locks in ascending wallet UUID/ID order, regardless of transfer direction.
5. Re-read payer balance after locks and validate sufficient funds and active wallet status.
6. Create a `financial_transactions` row with a unique human-readable reference and status `POSTED` within the successful transaction. A failed attempt does not create a misleading posted record; failures are represented in idempotency/audit data as appropriate.
7. Insert balanced ledger entries.
8. Decrement payer and increment recipient materialized balances using integer arithmetic. Enforce a database `CHECK` against negative user balances as defense in depth.
9. If applicable, update the locked money request to `ACCEPTED` and link the transaction.
10. Insert audit and outbox rows in the same transaction.
11. Store the completed idempotency response/status.
12. Commit. Return success only after commit; publish no notification before commit.

Any statement failure, timeout, deadlock victim selection, or constraint violation rolls back every operation. Known serialization/deadlock errors may be retried by the service a small bounded number of times using jitter, under the same idempotency key.

### 9.3 Initial demo funding

- Amount: `10,000,000` poisha (৳100,000.00).
- Debit: platform `DEMO_FUNDING_EQUITY` account.
- Credit: new user's `WALLET_LIABILITY` account.
- Transaction type: `INITIAL_FUNDING`.
- Deterministic uniqueness: unique `(type, beneficiary_user_id)` or equivalent `initial_funding_user_id` constraint, plus one BDT wallet per user.
- Funding runs in the same transaction that activates onboarding. Duplicate callback, PIN-submit, process retry, or returning login returns the existing result and cannot create a second funding event.
- The platform equity account may carry a debit balance; that is expected and represents issued demo value. Total debits and credits across the complete ledger still balance, so user-to-user transfers neither create nor destroy demo value.

### 9.4 Reversals and failure handling

- Never mutate/delete posted transactions or ledger entries.
- A reversal creates a new `REVERSAL` financial transaction linked through `reverses_transaction_id`, with debit and credit sides opposite to the original.
- Only one full reversal per transaction is allowed in MVP through a unique constraint. Partial reversals are future scope.
- Reversal also locks affected wallets, checks policy/available funds as applicable, updates projections, writes ledger/outbox/audit rows, and commits atomically.
- The MVP has no user-facing reversal endpoint; it is an operator-controlled future capability. Demo corrections should be made through a reviewed script/service that invokes the same domain operation, never raw balance edits.

### 9.5 Reconciliation

A BullMQ-scheduled worker initiates reconciliation hourly for recent data and nightly for a full/incremental account sweep. It queries PostgreSQL, but correctness does not depend on Redis retaining the schedule; an external scheduler/cron should also be able to trigger a run safely.

Checks include:

- Each posted transaction has entries and `SUM(debits) = SUM(credits)`.
- No orphan ledger entry, missing account, invalid side, non-positive entry, duplicate initial funding, or invalid reversal relationship exists.
- Accepted requests have one linked posted request-payment transaction; non-accepted requests have none.
- For each wallet, `available_balance = SUM(credits) - SUM(debits)` under the liability-account convention.
- No user wallet has a negative materialized or derived balance.
- Transaction currency matches all account/entry currencies.
- Outbox records are not stuck beyond an alert threshold.

Each run records start/end, scope, counts, checksum/summary, and status. Every mismatch creates a traceable exception with account/transaction IDs and expected/actual values, emits a high-severity alert, and is never “fixed” automatically by overwriting the ledger. Operators investigate and use a compensating/reversal entry or rebuild a projection from the ledger after approval.

## 10. Double-Entry Ledger Design

### 10.1 Accounts

Each ledger account has one currency and one type:

- `WALLET_LIABILITY`: one per user and currency. User funds are a liability of the platform. Credits increase the user's balance; debits decrease it.
- `DEMO_FUNDING_EQUITY`: platform system account for issuing demo funds. Debits represent demo value issued to users.
- Future types may include fee revenue, clearing, suspense, or adjustment accounts, but they are not needed for MVP.

Wallet and ledger account may be represented by one `wallets` row plus account metadata or separate `wallets` and `ledger_accounts` rows. This PRD recommends separate rows: `wallets` owns product state/materialized balance, while `ledger_accounts` owns accounting identity. Each wallet has exactly one linked liability ledger account.

### 10.2 Entry semantics

Each `ledger_entries` row contains exactly one `side`: `DEBIT` or `CREDIT`, and a positive `amount`. Do not store arbitrary signed entry amounts.

| Event            | Account                      | Side              | Effect                 |
| ---------------- | ---------------------------- | ----------------- | ---------------------- |
| Initial ৳100,000 | Platform demo-funding equity | Debit 10,000,000  | Demo issuance source   |
| Initial ৳100,000 | User wallet liability        | Credit 10,000,000 | User balance increases |
| User A sends ৳25 | User A wallet liability      | Debit 2,500       | A balance decreases    |
| User A sends ৳25 | User B wallet liability      | Credit 2,500      | B balance increases    |

The transaction-level invariant is `SUM(DEBIT.amount) = SUM(CREDIT.amount)`. For a wallet liability account, derived user balance is `credits - debits`. The sum of all signed entries, with debits negative and credits positive for this balancing calculation, is zero per transaction.

### 10.3 Transaction grouping and immutability

- One `financial_transactions` row groups all entries for one business event and owns the public reference, type, status, payer/payee, amount, currency, note, and timestamps.
- Every entry references both the transaction and one ledger account.
- `POSTED` means committed and financially effective. `REVERSED` may be a derived/display status when a linked reversal exists; the original record remains posted and immutable.
- Application database permissions should allow insert/select but deny ledger update/delete. A database trigger is recommended in production; MVP must at least expose no update/delete code path and test immutability.
- Balance checks are enforced in application transaction logic and database constraints; ledger balancing across rows is verified before commit in the service and continuously by reconciliation. A deferred database constraint/trigger may be added later.

## 11. Concurrency and Race Condition Handling

### 11.1 Locking rules

- Lock every materialized wallet row whose balance will change using PostgreSQL `FOR UPDATE` on the primary.
- Acquire all wallet locks in ascending stable wallet ID order, never sender-first, to reduce deadlocks for opposite-direction transfers.
- Request acceptance first locks its single `money_requests` row, then wallet rows in ascending order. Every code path that both changes a request and moves funds must use this exact order.
- Initial funding locks/creates the user's wallet and uses a uniqueness constraint; the shared platform account does not need a materialized balance authorization check, but its accounting identity must exist.
- Verify payer balance only after acquiring locks. The value read before a lock is advisory and cannot authorize payment.
- Hold locks for the shortest possible period. PIN hashing, Google calls, client interactions, and unrelated network calls occur before the financial transaction opens. No Redis/BullMQ/network operation runs inside it.

Prisma does not provide a high-level row-lock API for every case; use parameterized `$queryRaw`/`$executeRaw` within an interactive Prisma transaction for `SELECT ... FOR UPDATE`. Never interpolate untrusted values. Configure a bounded transaction timeout and retry known deadlock/serialization errors.

### 11.2 Concurrent behavior

Example: a wallet with ৳100 concurrently sends ৳80 twice. The first transaction locks the wallet, validates ৳100, commits ৳20. The second waits, obtains the lock, re-reads ৳20, fails with `INSUFFICIENT_FUNDS`, and makes no ledger/balance change.

For two users paying each other concurrently, deterministic wallet lock ordering prevents the common A-then-B/B-then-A deadlock. PostgreSQL can still detect rare deadlocks involving other resources; one transaction is retried under its idempotency key.

For accept vs decline/cancel/expiry, the first conditional lock/update from `PENDING` wins. The loser observes a terminal status and cannot post money.

### 11.3 Isolation and consistency

- PostgreSQL `READ COMMITTED` plus explicit row locks is sufficient for the MVP transfer invariants. `SERIALIZABLE` may be used for onboarding/initial funding or all money operations if load testing supports it, with retry handling.
- Financial writes, balance authorization reads, immediate post-transfer reads, request acceptance, and idempotency records use the primary.
- Read replicas are limited to stale-tolerant history, notifications, public profile/search, and analytics. API responses should expose `asOf`/document eventual consistency where applicable.

## 12. Idempotency Strategy

### 12.1 Client and scope

- Required header for money movements: `Idempotency-Key: <UUID v4 or UUID v7>`.
- Required for send, request acceptance, initial funding/PIN completion, and future reversals. Recommended for request creation and all request state mutations.
- Scope is `(authenticated_user_id, operation, idempotency_key)`. A key used by another user or operation does not collide.
- The client creates a new key only for a new user intent. Network retries retain the exact body and key.

### 12.2 Storage and lifecycle

The `idempotency_keys` table stores scope, key, canonical request fingerprint, status (`PROCESSING`, `COMPLETED`, `FAILED_RETRYABLE`, `FAILED_FINAL`), HTTP status, sanitized response body/reference, timestamps, expiry, and optional locked/owner metadata.

1. Canonicalize method, route/operation, relevant path IDs, currency, amount string, recipient/request ID, and note; hash with SHA-256. Never include plaintext PIN in the fingerprint or storage.
2. Insert `PROCESSING` under a unique scoped constraint. If it exists, compare fingerprints.
3. Different fingerprint returns HTTP `409 IDEMPOTENCY_CONFLICT` and performs no action.
4. `COMPLETED` or `FAILED_FINAL` returns the stored original status/body. Do not re-run PIN verification or movement.
5. Active `PROCESSING` returns HTTP `409 IDEMPOTENCY_IN_PROGRESS` with `Retry-After`, or waits briefly then reloads.
6. A stale `PROCESSING` record is safely recovered only after checking for a linked financial reference/transaction; it must never blindly repeat a possibly committed movement.
7. Financial transaction creation and idempotency completion occur atomically wherever possible. Store the financial transaction ID under a unique relationship.

Retain successful financial idempotency rows for at least 90 days in the demo and archive/retain the immutable financial reference indefinitely. Failed validation records may expire after 24 hours; abuse/rate-limit audit evidence follows audit retention. At production scale, partition and archive records rather than weakening duplicate guarantees.

### 12.3 Abuse protection

- Validate key format and maximum length (128 characters).
- Rate-limit unique keys per user/IP so attackers cannot fill storage.
- Store only bounded sanitized responses, not tokens, PINs, or full sensitive payloads.
- A key is not authorization; every first request still requires authentication, ownership, PIN, and validation.

## 13. Database Architecture

### 13.1 PostgreSQL and Prisma rules

- PostgreSQL primary is authoritative; use foreign keys, unique constraints, `CHECK` constraints, and indexes in addition to application validation.
- IDs should be UUIDv7 (time-sortable) or UUIDv4 consistently. Public transaction references are separate, non-guessable values such as `TXN-<ULID>`.
- Store money in `BIGINT`; Prisma uses `BigInt`. Serialize through explicit API mappers, because native JSON cannot encode JavaScript `bigint`.
- All financial timestamps are `TIMESTAMPTZ`. Tables include `created_at`; mutable non-ledger entities include `updated_at`.
- Soft deletion is not permitted for ledger history. User closure changes status and preserves financial records.

### 13.2 Conceptual schema

#### `users`

- **Purpose:** application identity and lifecycle.
- **Fields:** `id` PK, `email`, `normalized_email`, `name`, optional `avatar_url`, `status` (`PENDING_PIN`, `ACTIVE`, `SUSPENDED`, `CLOSED`), `pin_hash`, `pin_algorithm`, `pin_version`, `pin_set_at`, `pin_locked_until`, `created_at`, `updated_at`, `last_login_at`.
- **Constraints:** unique `normalized_email`; active user requires non-null PIN fields; no plaintext password/PIN column.
- **Indexes:** unique normalized email; `(status, created_at)` for operations.

#### `auth_identities`

- **Purpose:** external Google identity linkage.
- **Fields:** `id` PK, `user_id` FK users, `provider` (`GOOGLE`), `provider_subject`, `provider_email`, `created_at`, `last_used_at`.
- **Constraints:** unique `(provider, provider_subject)`; one Google identity per user in MVP; FK restrict/delete according to identity-retention policy.
- **Indexes:** `user_id`.

#### `auth_sessions`

- **Purpose:** refresh-token/session lifecycle and revocation.
- **Fields:** `id` PK/session ID, `user_id` FK, hashed refresh token or token family ID, `pin_version`, optional device metadata, `expires_at`, `revoked_at`, `last_used_at`, `created_at`.
- **Constraints/indexes:** unique token hash/family; `(user_id, revoked_at)`, `expires_at`.

#### `wallets`

- **Purpose:** one user wallet and strongly consistent materialized balance.
- **Fields:** `id` PK, `user_id` FK, `currency` (`BDT`), `available_balance BIGINT`, `status` (`ACTIVE`, `FROZEN`, `CLOSED`), `ledger_account_id` FK unique, `version BIGINT` optional for cache invalidation, timestamps.
- **Constraints:** unique `(user_id, currency)`; `available_balance >= 0`; currency fixed/validated; ledger account one-to-one.
- **Indexes:** `user_id`; `(status, currency)`.

#### `ledger_accounts`

- **Purpose:** immutable accounting identities for wallets and system accounts.
- **Fields:** `id` PK, nullable `owner_user_id` FK, `code`, `type` (`WALLET_LIABILITY`, `DEMO_FUNDING_EQUITY`), `currency`, `status`, `created_at`.
- **Constraints:** unique `code`; unique wallet owner/currency for wallet type; system account has no user; account currency cannot change after entries exist.
- **Indexes:** `(owner_user_id, currency)`, `(type, currency)`.

#### `system_accounts`

- **Purpose:** explicit registry for platform-owned accounting accounts.
- **Fields:** `id` PK, `name`, `purpose`, `currency`, `ledger_account_id` FK unique, `status`, timestamps.
- **Constraints:** unique `(purpose, currency)`; initial seed includes `DEMO_FUNDING`/BDT.
- **Indexes:** purpose/currency unique index.

#### `financial_transactions`

- **Purpose:** business-level grouping/reference for each money movement.
- **Fields:** `id` PK, `reference`, `type` (`INITIAL_FUNDING`, `P2P_TRANSFER`, `REQUEST_PAYMENT`, `REVERSAL`), `status` (`POSTED`), `amount BIGINT`, `currency`, nullable `payer_wallet_id`, `payee_wallet_id`, `initiated_by_user_id`, `beneficiary_user_id` for initial funding, `money_request_id`, `reverses_transaction_id`, sanitized `note`, `posted_at`, `created_at`.
- **Constraints:** unique reference; amount > 0; currency consistency; unique `money_request_id` when non-null; unique `reverses_transaction_id` when non-null; unique initial funding beneficiary via partial unique index on `beneficiary_user_id WHERE type='INITIAL_FUNDING'`; no self-transfer.
- **Indexes:** `(payer_wallet_id, posted_at DESC, id)`, `(payee_wallet_id, posted_at DESC, id)`, `(type, posted_at)`, `money_request_id`, reference.

#### `ledger_entries`

- **Purpose:** append-only debit/credit lines.
- **Fields:** `id` PK, `financial_transaction_id` FK, `ledger_account_id` FK, `side` (`DEBIT`, `CREDIT`), `amount BIGINT`, `currency`, `created_at`.
- **Constraints:** amount > 0; account/transaction currency match (service plus reconciliation, optionally trigger); MVP unique `(financial_transaction_id, ledger_account_id, side)`; updates/deletes denied.
- **Indexes:** `(financial_transaction_id)`, `(ledger_account_id, created_at, id)`, `(ledger_account_id, side)`.

#### `money_requests`

- **Purpose:** request lifecycle and optional payment link.
- **Fields:** `id` PK, `reference`, `requester_user_id` FK, `payer_user_id` FK, `amount BIGINT`, `currency`, `note`, `status`, `expires_at`, `resolved_at`, `accepted_transaction_id` FK unique nullable, `created_at`, `updated_at`.
- **Constraints:** requester differs from payer; amount > 0; accepted status requires transaction, other statuses do not; unique reference.
- **Indexes:** `(payer_user_id, status, created_at DESC)`, `(requester_user_id, status, created_at DESC)`, `(status, expires_at)`.

#### `notifications`

- **Purpose:** persistent user notification inbox.
- **Fields:** `id` PK, `user_id` FK, `type`, `title`, `body`, `entity_type`, `entity_id`, `deduplication_key`, `read_at`, `created_at`.
- **Constraints:** unique `(user_id, deduplication_key)` for idempotent consumption.
- **Indexes:** `(user_id, created_at DESC, id)`, partial `(user_id, created_at DESC) WHERE read_at IS NULL`.

#### `idempotency_keys`

- **Purpose:** deduplicate state-changing operations and replay original results.
- **Fields:** `id` PK, `user_id` FK, `operation`, `key`, `request_hash`, `status`, `response_status`, bounded `response_body JSONB`, nullable `financial_transaction_id` FK, `created_at`, `updated_at`, `expires_at`.
- **Constraints:** unique `(user_id, operation, key)`; key length <= 128; one idempotency record to financial transaction as applicable.
- **Indexes:** `expires_at`, `financial_transaction_id`, `(status, updated_at)`.

#### `audit_logs`

- **Purpose:** append-only security/business audit trail, not the accounting ledger.
- **Fields:** `id` PK, nullable `actor_user_id`, `action`, `target_type`, `target_id`, `result`, request/correlation ID, redacted IP/user-agent or hashes as policy permits, safe `metadata JSONB`, `created_at`.
- **Constraints:** no secrets/PINs/tokens; application update/delete denied.
- **Indexes:** `(actor_user_id, created_at DESC)`, `(target_type, target_id, created_at)`, `(action, created_at)`.

#### `outbox_events`

- **Purpose:** reliably bridge committed database state to BullMQ/notifications/SSE.
- **Fields:** `id` PK, `aggregate_type`, `aggregate_id`, `event_type`, schema `version`, bounded `payload JSONB`, `status` (`PENDING`, `PUBLISHED`, `FAILED`), `attempts`, `available_at`, `published_at`, `last_error` redacted, `created_at`.
- **Constraints:** event ID is consumer deduplication key; payload excludes PIN/token data.
- **Indexes:** `(status, available_at, created_at)`, `(aggregate_type, aggregate_id)`.

#### `reconciliation_runs` and `reconciliation_exceptions`

- **Purpose:** operational evidence and traceable financial anomalies.
- **Fields:** run identity/type/status/scope/times/counts; exception references to run, account/transaction/request, category, expected/actual safe values, resolution status/notes.
- **Constraints/indexes:** append-only findings; index open exceptions and run timestamps.

### 13.3 Data retention

- Financial transactions, ledger entries, and their audit references: indefinite for the demo unless the whole environment is intentionally reset.
- Notifications: 12 months recommended; archive older rows.
- Application sessions: delete/archive after expiry plus a short security window.
- Idempotency: minimum 90 days for successful financial operations as defined above.
- Audit logs: minimum 1 year for demo/prototype; production policy depends on regulation.
- User deletion requests anonymize non-required profile data while preserving ledger integrity and stable pseudonymous references.

### 13.4 Monorepo architecture

Recommended practical structure, aligned to the existing repository:

```text
apps/
  web/                 # React/Next.js client, Tailwind, Shadcn UI
  api/                 # Stateless Express REST API and SSE endpoint
  worker/              # BullMQ/outbox/reconciliation workers (may share API code)
packages/
  auth/                # Google OIDC, app tokens, PIN hashing/verification
  config/              # Typed environment configuration
  database/            # Prisma schema/client/migrations and transaction helpers
  domain/              # Wallet, transfer, request, ledger services (recommended)
  types/               # Shared API/domain TypeScript types, no server secrets
  validation/          # Shared Zod request/query schemas
  ui/                  # Shared Shadcn-based components/design tokens
  hooks/               # Reusable client hooks
  utils/               # Money formatting, references, safe generic utilities
  eslint-config/
  typescript-config/
```

`apps/api` and `apps/worker` call the same domain package; they do not duplicate financial logic. If time is constrained, the worker entrypoint may live inside `apps/api` but must run as a separate process in deployment. The web application currently uses Next.js as its React framework; this remains compatible with the requested React frontend.

## 14. API Specification

### 14.1 Conventions

- Base path: `/api/v1`.
- Protected requests use `Authorization: Bearer <short-lived-access-token>` if cross-origin, or a secure HttpOnly cookie/session arrangement if same-site. The recommended browser strategy is HttpOnly secure cookies; see Security.
- Mutation responses and errors include `requestId`. Money movements require `Idempotency-Key`.
- Success envelope:

```json
{
  "data": {},
  "meta": { "requestId": "req_..." }
}
```

- Error envelope:

```json
{
  "error": {
    "code": "INSUFFICIENT_FUNDS",
    "message": "The wallet does not have enough available balance.",
    "fieldErrors": {}
  },
  "meta": { "requestId": "req_..." }
}
```

- Common statuses: `400 VALIDATION_ERROR`, `401 UNAUTHENTICATED`, `403 FORBIDDEN`/`PIN_LOCKED`, `404 NOT_FOUND`, `409 CONFLICT`/idempotency or state conflict, `422 INSUFFICIENT_FUNDS`/`INVALID_PIN`, `429 RATE_LIMITED`, and `500 INTERNAL_ERROR`.
- Sensitive user lookup should use generic/not-found responses and rate limiting to reduce email enumeration.

### 14.2 Authentication and profile

#### `GET /auth/google/start`

- **Auth:** none.
- **Input:** optional validated `returnTo` restricted to allowed origins/routes.
- **Behavior:** creates state, nonce, and PKCE context; redirects to Google.
- **Errors:** invalid redirect, provider unavailable.

#### `GET /auth/google/callback`

- **Auth:** Google callback state/authorization code.
- **Input:** query `code`, `state` or provider error.
- **Response:** establishes restricted onboarding or normal application session and redirects to `/onboarding/pin` or `/dashboard`. API-only alternative may return `{ user, onboardingRequired }` without exposing Google tokens.
- **Errors:** invalid/expired state, invalid claims, unverified email, account conflict, suspended user.

#### `POST /auth/refresh`

- **Auth:** secure refresh cookie/token.
- **Behavior:** rotates refresh token and returns/sets a short-lived access token.
- **Errors:** expired, revoked, reuse detected. Reuse revokes the token family.

#### `POST /auth/logout`

- **Auth:** application session.
- **Behavior:** revokes current refresh session and clears cookies. Idempotent.

#### `GET /me`

- **Auth:** active or restricted onboarding session as appropriate.
- **Response:** `{ id, name, email, avatarUrl, status, pinConfigured, createdAt }`.

#### `PATCH /me`

- **Auth:** active user.
- **Body:** `{ "name": "Display Name" }` if editable names are included in MVP.
- **Validation:** trimmed 1-100 characters. Email cannot be directly edited because it is the Google identity and transfer address.
- **Errors:** validation, unauthorized.

### 14.3 PIN endpoints

#### `POST /security/pin/setup`

- **Auth:** restricted `PENDING_PIN` onboarding session.
- **Header:** `Idempotency-Key` required.
- **Body:** `{ "pin": "123789", "confirmPin": "123789" }`.
- **Validation:** exact six digits, confirmation, denylist/policy, rate limits.
- **Response:** HTTP `201`, active user/session and `{ initialFundingReference, balancePoisha: "10000000", currency: "BDT" }`.
- **Errors:** invalid PIN, already configured (return existing completed outcome where matching), idempotency conflict, onboarding expired.

#### `POST /security/pin/change`

- **Auth:** active user.
- **Body:** `{ "currentPin": "...", "newPin": "...", "confirmPin": "..." }`.
- **Response:** `{ changedAt }`; revoke other sessions.
- **Errors:** invalid/locked PIN, reused/same PIN, policy failure, rate limit.

#### `POST /security/pin/reset/start`

- **Auth:** active user.
- **Behavior:** initiates fresh Google OIDC re-authentication; returns redirect or sets flow context.

#### `POST /security/pin/reset/complete`

- **Auth:** short-lived, single-use, recently Google-verified reset context.
- **Body:** `{ "newPin": "...", "confirmPin": "..." }`.
- **Response:** reset timestamp and new/restricted session behavior; all previous refresh sessions revoked.
- **Errors:** expired/used reset token, policy failure, rate limit.

### 14.4 Wallet and user discovery

#### `GET /wallet/balance`

- **Auth:** active user.
- **Query:** none for MVP.
- **Response:** `{ walletId, currency: "BDT", availableBalancePoisha: "10000000", availableBalanceDisplay: "100,000.00", asOf, version }`.
- **Consistency:** primary/strong for MVP; `Cache-Control: no-store` for sensitive responses.

#### `GET /users/search?email=<email>`

- **Auth:** active user.
- **Validation:** valid email, exact normalized match; debounce client-side; server rate limit.
- **Response:** `{ id, name, maskedOrDisplayEmail, avatarUrl }` for an active non-self user. The selected transfer uses immutable returned user ID plus server re-validation; do not trust displayed email alone.
- **Errors:** generic `404 USER_NOT_FOUND`, self selection, rate limit. Do not expose balances or internal status.

### 14.5 Transfers

#### `POST /transfers`

- **Auth:** active user.
- **Header:** `Idempotency-Key` required.
- **Body:**

```json
{
  "recipientUserId": "uuid",
  "amountPoisha": "2500",
  "currency": "BDT",
  "note": "Lunch",
  "transactionPin": "123789"
}
```

- **Validation:** recipient exists/active/non-self; positive integer string; configured bounds; BDT; note <= 280; valid/unlocked PIN; sufficient balance checked after locks.
- **Response:** HTTP `201` with `{ transaction: { id, reference, type, status, amountPoisha, currency, sender, recipient, note, postedAt }, resultingBalancePoisha }`.
- **Errors:** invalid PIN, PIN locked, recipient not found, self-transfer, insufficient funds, wallet frozen, duplicate conflict/in progress, rate limit. No failure may partially change financial state.

#### `GET /transactions`

- **Auth:** active user.
- **Query:** `cursor`, `limit=20` (max 100), `from`, `to`, `minAmountPoisha`, `maxAmountPoisha`, repeatable/comma-separated `type`, `direction=SENT|RECEIVED`, `category=SENT|RECEIVED|REQUEST_PAYMENT`, `search`, `sort=newest|oldest`.
- **Validation:** ISO-8601 date range with `from <= to`; integer strings; bounded search length; stable cursor compatible with sort/filter.
- **Response:** `{ items: [...], pageInfo: { nextCursor, hasNextPage } }`. Each item contains reference, amount, direction, type/category, sender, recipient, status, note, request ID if any, and posted time.
- **Errors:** invalid filter/cursor.

#### `GET /transactions/:transactionId`

- **Auth:** active user who is payer or payee/beneficiary.
- **Response:** full user-safe details, ledger-independent human representation, related request/reversal references where applicable.
- **Errors:** return `404` for nonexistent or unauthorized resources to avoid disclosure.

### 14.6 Money requests

#### `POST /money-requests`

- **Auth:** active user.
- **Header:** idempotency key recommended/required by this PRD for safe retries.
- **Body:** `{ "payerUserId": "uuid", "amountPoisha": "2500", "currency": "BDT", "note": "Tickets" }`.
- **Validation:** active non-self payer, amount/range, BDT, note, spam/rate limits.
- **Response:** HTTP `201`, request object with `PENDING` and `expiresAt`.
- **Errors:** user not found, self-request, validation, idempotency/rate limit.

#### `GET /money-requests`

- **Auth:** active user.
- **Query:** `box=incoming|outgoing`, repeatable `status`, `cursor`, `limit`, `sort`.
- **Response:** paginated request summaries with counterpart, amount, note, status, timestamps, and actions currently allowed.

#### `GET /money-requests/:requestId`

- **Auth:** requester or payer.
- **Response:** request detail and linked payment summary if accepted.
- **Errors:** unauthorized appears as `404`.

#### `POST /money-requests/:requestId/accept`

- **Auth:** request payer.
- **Header:** `Idempotency-Key` required.
- **Body:** `{ "transactionPin": "123789" }`; amount and recipient come only from the locked request row, not client input.
- **Response:** request `ACCEPTED`, posted transaction, and payer resulting balance.
- **Errors:** invalid/locked PIN, insufficient funds, expired/not pending, forbidden, idempotency conflict, rate limit.

#### `POST /money-requests/:requestId/decline`

- **Auth:** request payer.
- **Header:** `Idempotency-Key` required.
- **Body:** empty or optional bounded reason omitted from MVP.
- **Response:** updated `DECLINED` request. No ledger entries.
- **Errors:** expired/not pending, forbidden, conflict.

#### `POST /money-requests/:requestId/cancel`

- **Auth:** requester.
- **Header:** `Idempotency-Key` required.
- **Response:** updated `CANCELLED` request. No ledger entries.
- **Errors:** expired/not pending, forbidden, conflict.

### 14.7 Notifications and real-time updates

#### `GET /notifications`

- **Auth:** active user.
- **Query:** `cursor`, `limit` max 100, `unreadOnly=true|false`, optional type.
- **Response:** `{ items, unreadCount, pageInfo }`.

#### `GET /notifications/unread-count`

- **Auth:** active user.
- **Response:** `{ unreadCount }`.

#### `PATCH /notifications/:notificationId/read`

- **Auth:** notification owner.
- **Body:** none.
- **Behavior:** sets `read_at` once; repeated calls return current notification.
- **Errors:** unauthorized/nonexistent as `404`.

#### `POST /notifications/read-all`

- **Auth:** active user.
- **Body:** optional `{ "before": "ISO timestamp" }` to avoid racing newly arrived notifications.
- **Response:** `{ updatedCount, unreadCount }`.

#### `GET /events`

- **Auth:** active cookie/bearer session suitable for SSE.
- **Response:** `text/event-stream` with notification and cache-invalidation events; no PIN or sensitive payload. Client reconnects with backoff and falls back to polling.

### 14.8 Operational endpoints

- `GET /health/live`: process liveness; public but minimal.
- `GET /health/ready`: dependency readiness; protect details from public exposure.
- Manual reconciliation trigger/status endpoints are operator-only and future scope; scheduled worker is MVP if time permits, with a runnable CLI fallback mandatory.

## 15. Frontend Architecture and Screens

### 15.1 Experience principles

- Clean, modern, mobile-first fintech UI using Tailwind CSS and Shadcn UI components.
- Strong visual distinction between demo funds and real money: persistent “Demo wallet” badge and onboarding disclaimer.
- Amounts are large and legible; confirmations always repeat counterparty and exact amount.
- Never optimistically claim a financial success before server commit. Buttons may become disabled while pending, but idempotency remains the server guarantee.
- Accessibility target: WCAG 2.1 AA fundamentals, keyboard operation, visible focus, labelled PIN inputs, sufficient contrast, and live regions/toasts for results.
- Responsive navigation: bottom navigation/action bar on mobile; sidebar/top bar on desktop. Avoid exposing full emails unnecessarily in shared-screen views.

### 15.2 Client architecture

- `apps/web` is the React application using its existing Next.js framework.
- Use route groups/layouts for public onboarding and authenticated wallet screens.
- Use a query/cache library if available (for example TanStack Query) for server state. Financial mutation success writes the returned balance into cache and invalidates balance/history/request queries.
- Shared request/response types live in `packages/types`; runtime Zod schemas live in `packages/validation`. The API remains authoritative even when the browser validates.
- Store no transaction PIN, Google token, or refresh token in React state longer than required; clear PIN immediately after submission. Never use localStorage for bearer/refresh tokens.
- Use skeletons for initial loading, inline field errors for validation, retry affordances for transient reads, and stable idempotency keys across mutation retries.

### 15.3 Screens

#### Authentication/onboarding

- **Purpose:** communicate demo value and start Google login.
- **Components:** product mark, concise benefits, demo disclaimer, Google button, privacy/security note.
- **Flow:** start OIDC; callback routes active users to dashboard and new users to PIN setup.
- **States:** disabled/loading button, provider/callback error with safe retry, suspended/account-conflict help message.

#### Transaction PIN setup

- **Purpose:** establish the separate confirmation factor and complete funding.
- **Components:** two masked six-digit PIN fields, policy checklist, show/hide control if accessible, funding explanation, submit button.
- **Flow:** validate, submit with idempotency key, activate/fund, route to dashboard.
- **States:** onboarding-session expiry, mismatch/policy errors, processing, safe retry, success panel showing ৳100,000 demo credit.

#### Dashboard and balance overview

- **Purpose:** at-a-glance wallet status and primary actions.
- **Components:** demo balance card, Send/Request actions, pending-request indicator, latest transactions, notification badge, demo disclaimer.
- **Flow:** refresh primary balance and recent data; navigate to detail/actions.
- **States:** balance skeleton (never show misleading zero), no-transactions welcome state, degraded notification warning, fetch error with retry.

#### Send Money

- **Purpose:** complete a reviewed transfer safely.
- **Components:** email search/autocomplete, recipient identity card, currency amount input, note, review sheet/dialog, PIN dialog, result receipt.
- **Flow:** search -> enter -> review -> PIN -> committed result.
- **States:** debounced search loading, no user/self error, invalid/insufficient amount, PIN error/lock countdown, submitting-disabled state, conflict/in-progress recovery, success reference and balance.

#### Request Money

- **Purpose:** create a no-money-movement request.
- **Components:** payer search, amount, note, expiry text, review/submit, success link.
- **States:** search and validation states, spam/rate-limit message, empty/success states.

#### Pending Requests

- **Purpose:** manage incoming and outgoing request lifecycle.
- **Components:** Incoming/Outgoing tabs, status chips, request cards/table, filters, Accept/Decline/Cancel actions, accept review + PIN dialog.
- **States:** loading skeleton, empty incoming/outgoing guidance, terminal-race refresh message, insufficient-funds and invalid-PIN errors that leave request pending, success feedback.

#### Transaction History

- **Purpose:** discover and audit personal activity.
- **Components:** search, date picker/range, amount range, type/direction filters, newest/oldest sort, paginated/infinite list, clear filters.
- **States:** skeleton, no activity, no filter results, invalid range, load-more error. Preserve filters in URL where practical.

#### Transaction Details

- **Purpose:** present a receipt-like record.
- **Components:** status, amount/direction, sender/recipient, reference with copy action, posted time/timezone, note, request/reversal link, demo label.
- **States:** loading, not found/unauthorized, retry for transient failure.

#### Notifications

- **Purpose:** review account events.
- **Components:** unread badge, list grouped by date, type icons, mark-read and mark-all, links to related entity.
- **States:** skeleton, empty state, offline/reconnect status, pagination failure. New SSE items appear without disrupting the user's scroll.

#### Profile and Security settings

- **Purpose:** identity/session and PIN management.
- **Components:** Google profile summary, immutable email explanation, change PIN form, reset PIN re-auth flow, logout, session list/revoke if time permits.
- **States:** save/re-auth progress, current PIN failure, policy errors, lock countdown, reset token expiry, security success notification.

### 15.4 Feedback and error behavior

- Use inline errors for correctable fields and toast/banner for operation-level outcomes.
- A timeout after submission shows “Checking transfer status” and retries with the same idempotency key; it must not invite a new-key submission until the original outcome is resolved.
- An unexpected error always exposes the request ID for support, not raw technical details.
- Client-side balance is informational; the server may reject for insufficient funds due to concurrent activity and the UI must refresh.

## 16. Security Requirements

### 16.1 Security model separation

- **Authentication:** proves the user controls the linked Google identity and establishes an application session.
- **Authorization:** checks whether that authenticated user may read/mutate the requested user, wallet, transaction, money request, or notification.
- **Transaction confirmation:** verifies the separate PIN for a specific high-risk money movement. A valid PIN never grants access to another user's resources and is not a login credential.

### 16.2 Google OIDC

- Use maintained OAuth/OIDC libraries; never implement signature validation manually.
- Authorization Code + PKCE, unpredictable state/nonce, exact redirect URI allowlist, verified issuer/audience/signature/expiry, and verified email are mandatory.
- Do not accept a client-supplied Google profile as proof. The backend validates/exchanges the code or validates an ID token acquired through the secure flow.
- Store only necessary identity claims. Google access/refresh tokens are not needed after identity verification unless a future Google API feature explicitly requires them.
- Account linking on changed email/provider conflict requires explicit verified flow; no silent merge.

### 16.3 Application sessions and tokens

- Recommended browser strategy: short-lived access token (5-15 minutes) and rotating refresh token in `Secure`, `HttpOnly`, `SameSite=Lax` cookies, with CSRF protection for cookie-authenticated mutations (same-site policy plus CSRF token/origin checks). If bearer access tokens are used, keep them in memory, not localStorage.
- Refresh tokens are random/high entropy or signed with server-side session tracking, hashed at rest, rotated on use, and revocable. Detect token-family reuse.
- JWTs use an asymmetric algorithm with key ID/rotation where feasible and validate issuer, audience, expiry, not-before, subject, and session ID. Never put PIN, balance, or sensitive profile data in JWT claims.
- Logout revokes refresh session. PIN reset revokes all sessions; PIN change revokes other sessions. Access tokens expire quickly.

### 16.4 PIN security

- Argon2id parameters should meet the deployment's measured latency/memory budget (target roughly 100-250 ms verification), with a secret pepper outside the DB. Version hashes for future rehashing.
- Always compare through the password-hashing library's constant-time verify routine.
- Clear plaintext PIN references as soon as verification completes; body logging and error telemetry must redact PIN fields.
- Apply per-user, IP, and device-aware limits; durable lock threshold prevents Redis reset from removing an established lock.
- Generic invalid PIN response does not disclose attempt-count internals beyond a safe remaining-attempt warning if product chooses to show it.

### 16.5 Authorization and validation

- Every protected route derives user ID from the verified session, never request body/query.
- Transactions are visible only to involved users. Requests only to requester/payer. Notifications only to owner. Unauthorized object access returns `404` where enumeration is a concern.
- Validate request body, path, query, headers, content type, size, enums, money strings, dates, email, and notes through Zod and database constraints.
- Prisma parameterization protects normal queries. Any raw SQL for locks uses tagged/parameterized Prisma APIs; `$queryRawUnsafe` is prohibited with user input.
- Escape user-provided text on render. Configure Helmet/CSP, strict CORS allowlist, secure cookies, TLS, payload limits, and dependency scanning.

### 16.6 Rate limits

Redis-backed sliding-window/token-bucket limits use keys containing operation + user/session + normalized network signal. Suggested MVP defaults are configurable:

| Scope                         | Limit                                                 | Response                     |
| ----------------------------- | ----------------------------------------------------- | ---------------------------- |
| General authenticated API     | 120 requests/minute/user and 300/minute/IP            | `429`, retry metadata        |
| Google auth start/callback    | 10 starts/15 minutes/IP; 30 callbacks/hour/IP         | Temporarily reject/challenge |
| User email search             | 30/minute/user; 60/minute/IP                          | Prevent enumeration          |
| PIN verification failures     | 5/15 minutes/user -> 30-minute durable lock           | `PIN_LOCKED`                 |
| Transfer attempts             | 10/minute and 100/day/user                            | `429`; no financial mutation |
| Request creation              | 10/hour per payer/requester pair and 50/day/requester | `429`                        |
| Request accept/decline/cancel | 30/hour/user                                          | `429`                        |
| Idempotency keys              | 200 new keys/day/user/operation class                 | Reject storage abuse         |

Successful legitimate scale can tune these limits. Redis scripts/Lua or an atomic library prevent counter races. When Redis is unavailable, general reads may use a conservative local fallback, but financial/PIN operations fail closed or use a database-backed fallback so brute-force controls are not bypassed.

### 16.7 Secrets, logging, and audit

- Secrets include DB/Redis URLs, Google client secret, JWT signing keys, cookie/CSRF secrets, and PIN pepper. Load through validated environment variables locally and a secret manager in deployed environments. Commit only `.env.example`, never real `.env` values.
- Use least-privilege database roles. Migration role may alter schema; runtime role cannot update/delete ledger/audit rows through normal permissions.
- Audit login success/failure category, logout, PIN setup/change/reset/lock, transfer/request state actions, session revocation, reconciliation findings, and operator actions.
- Logs/audit never contain PINs, PIN hashes, tokens, full cookies, Google authorization codes, secret values, or complete sensitive body dumps. Hash/redact IP/device identifiers according to policy.

## 17. Scalability Plan for 10 Million Users

### 17.1 Stateless compute

- Run multiple stateless API instances behind a load balancer. Sessions, idempotency, rate limits, and jobs live in PostgreSQL/Redis rather than process memory.
- Autoscale based on latency, CPU, DB pool pressure, and queue lag. Use bounded per-instance PostgreSQL pools with a pooler such as PgBouncer.
- Run worker pools separately so notification/reconciliation spikes cannot consume API capacity.
- SSE connections can be served by dedicated instances later; Redis pub/sub or streams fan out ephemeral updates while PostgreSQL notifications remain durable.

### 17.2 Database evolution

- Initial: one highly available PostgreSQL primary, backups/PITR, indexed tables, and transactional modular monolith.
- Add read replicas for stale-tolerant history, notification lists, user search, and analytics. Primary handles all writes, balance reads used for decisions, idempotency, locks, read-after-write confirmation, and request resolution.
- Use cursor pagination and covering/composite indexes. Avoid offset pagination at large depths.
- Partition large append-only tables (`ledger_entries`, `financial_transactions`, `audit_logs`, `outbox_events`, notifications) by time and/or hash/account strategy after measured need. Partitioning must preserve uniqueness and transaction-local invariants.
- Build a separate read model/search index for history/analytics only after scale requires it. It is eventually consistent and never authorizes financial operations.
- Sharding is future-last-resort. A wallet/account-affinity shard strategy keeps most transfers difficult because P2P crosses users; use a globally consistent ledger service or coordinated settlement design before sharding. Do not introduce distributed transactions casually.

### 17.3 Redis and caching

- Uses: rate limiting, BullMQ, ephemeral SSE fan-out, short-lived exact-user search/non-financial data, and optional derived display balance cache.
- Cache keys are namespaced/versioned and have TTLs. User/profile mutation invalidates after commit through outbox.
- If balance cache is introduced, key by wallet ID/version, update/invalidate after commit, keep TTL 5-15 seconds, mark response `asOf`, and bypass for confirmation/read-your-write. Cache misses load PostgreSQL; cache values never feed debit logic.
- Protect against cache stampede with short locks/request coalescing for non-financial reads. Redis eviction must affect performance only, not correctness.

### 17.4 Performance targets

- Public/authenticated read APIs: p95 <= 300 ms, p99 <= 700 ms under normal load.
- Transfer/request-accept API: p95 <= 800 ms, p99 <= 1.5 s excluding deliberate PIN hash tuning and transient lock contention; correctness outranks latency.
- Availability target for a future production service: 99.9% API, with zero accepted data loss for committed ledger entries.
- Notification event: p95 within 3 seconds of transaction commit.
- History first page uses indexed queries and avoids N+1 loads.

### 17.5 Reliability and disaster recovery

- Automated encrypted backups, point-in-time recovery, multi-zone primary/failover, restore drills, and replication-lag monitoring are future production requirements.
- Define RPO near zero for committed ledger writes and an RTO appropriate to business needs (recommended < 30 minutes initially).
- API must not acknowledge success until PostgreSQL commit succeeds. On ambiguous client/network outcome, idempotent status recovery returns the committed result.

## 18. Background Jobs and Event Processing

### 18.1 Outbox flow

1. Financial/request transaction inserts an `outbox_events` row in the same PostgreSQL commit.
2. A relay polls pending rows using `FOR UPDATE SKIP LOCKED`, claims batches, and enqueues BullMQ jobs keyed by outbox event ID.
3. After successful enqueue, relay marks event `PUBLISHED`. A crash can cause duplicate enqueue, so consumers must deduplicate by event ID/business key.
4. BullMQ workers create notification rows, publish SSE invalidations, and perform optional email/risk work.
5. Retries use exponential backoff and bounded attempts; exhausted jobs enter a dead-letter queue and alert operators.

At-least-once delivery is expected. Exactly-once observable notification creation comes from a database unique deduplication key, not from assuming the queue is exactly once.

### 18.2 Jobs

- **Notification projection:** create durable notification rows from transfer/request events.
- **Real-time fan-out:** push lightweight “refresh entity/unread count” events after durable notification exists.
- **Request expiry:** transition overdue pending requests in batches via conditional updates and emit events.
- **Reconciliation:** execute recent/hourly and broad/nightly checks and record runs/exceptions.
- **Outbox recovery:** detect pending/stuck events and retry safely.
- **Cleanup:** expire old sessions, eligible failed idempotency rows, and old queue metadata according to retention.
- **Email notifications:** nice to have; no financial details beyond safe summaries.
- **Fraud/risk analysis:** future asynchronous flagging. Pre-transaction hard limits remain synchronous; asynchronous risk must not undo an acknowledged transaction without a formal reversal workflow.

Financial posting itself is never a BullMQ job in the MVP. The request receives success only from a committed primary DB transaction. Queue outage may delay notifications, not lose or duplicate money.

## 19. Testing Strategy

### 19.1 Test levels

- **Unit tests:** money parsing/formatting, PIN policy, fingerprints, authorization predicates, state transitions, ledger entry construction, error mapping, and query validation.
- **Integration tests:** real PostgreSQL and Redis (containerized/test services), Prisma migrations, Google OIDC adapter mocked at provider boundary, auth/session lifecycle, API contracts, outbox relay, BullMQ consumer idempotency.
- **Financial transaction tests:** assert transaction rows, exactly balanced entries, projection deltas, audit/outbox creation, and rollback after injected failures at every step.
- **Concurrency tests:** use separate DB connections and synchronization barriers to initiate simultaneous debits/accept/decline actions; mocks alone are insufficient for row-lock behavior.
- **End-to-end tests:** browser onboarding, send, request/accept/decline, history/filter, notification/read, PIN change/reset, and responsive/mobile flows.
- **Security tests:** IDOR/ownership, token expiry/revocation/reuse, CSRF/CORS, malformed OIDC state/nonce, brute-force limits, injection/XSS payloads, sensitive log redaction, and raw-query parameterization.
- **Performance tests:** hot-wallet contention, common history query, rate limiter, outbox backlog recovery, and connection-pool saturation.

### 19.2 Critical scenarios that must never fail

1. Repeating one transfer 2+ times with the same key/body posts exactly once and returns the same reference/result.
2. Reusing a key with a different amount/recipient/note returns conflict and posts nothing new.
3. Two concurrent transfers whose sum exceeds balance result in only the affordable commit(s), never a negative balance.
4. Opposite-direction transfers do not produce an unrecoverable deadlock and remain balanced.
5. Failure injected after debit calculation, entry insertion, balance update, request update, or outbox insertion rolls back all changes.
6. New-user retries, duplicate Google callbacks, and repeated PIN setup yield one wallet and exactly one `10,000,000` poisha initial credit.
7. Every posted financial transaction has equal debit and credit totals and correct account sides.
8. Materialized balance equals ledger-derived balance after every test and after reversal.
9. Concurrent accept vs accept/decline/cancel/expiry settles a request at most once.
10. Invalid/locked PIN creates no ledger or balance change; five failures enforce lock.
11. A user cannot read or mutate another user's transaction, request, notification, session, or wallet through changed IDs.
12. Outbox worker retries create one notification per user/event and never affect the already committed transfer.
13. Redis unavailable cannot turn cache into authority or bypass durable PIN lock/financial validation.
14. Values beyond JavaScript safe integer range remain exact through DB/API/client serialization tests.

### 19.3 Quality gates

- Type checking, linting, unit/integration tests, migration validation, and build pass in CI.
- No schema migration is released without rollback/forward-fix planning and a test against representative data.
- Financial domain changes require tests for balance, ledger, rollback, concurrency, and idempotency invariants.
- Target unit coverage is secondary to invariant coverage; financial service branches should be exhaustively exercised.

## 20. MVP vs Future Scope

### 20.1 MVP / Must Have

- Google OIDC registration/login with verified unique email.
- Restricted onboarding, secure PIN setup, and exactly-once ledger-funded ৳100,000 demo balance.
- One BDT wallet per user with strongly consistent primary balance reads.
- Send money by exact email search, review, PIN confirmation, atomic locking, idempotency, and double-entry posting.
- Create/list/accept/decline/cancel requests and seven-day expiry behavior; scheduled expiry may use a simple worker/cron.
- Cursor-paginated transaction history with required search/filter/sort and transaction details.
- Persistent notification list, unread count, mark one/all read; BullMQ/outbox delivery. SSE or short polling provides near-real-time UX.
- PIN change and Google re-authenticated reset.
- Redis rate limits and BullMQ; database remains authoritative.
- Reconciliation runnable as a worker/CLI, with recorded mismatches and logs.
- Mobile-first Tailwind/Shadcn screens, loading/empty/error/success states, demo disclaimer.
- Structured logging, health checks, core metrics, audit logs, and critical financial/security tests.

### 20.2 Nice to Have

- Email notifications, richer SSE updates, session/device management, downloadable receipt, CSV history export.
- User avatars, richer exact-search UX, saved recipients, dark mode, localization/Bangla copy.
- Admin reconciliation dashboard and reviewed reversal workflow.
- Risk scoring, configurable velocity rules, suspicious activity flags.
- Read replica for history demonstration and a versioned short-lived display cache.

### 20.3 Future production scaling

- Regulatory/legal assessment, KYC/AML/sanctions, fraud operations, privacy and data residency controls.
- Real funding rails and withdrawal/cash-out with settlement, fees, limits, disputes, chargebacks, and customer support tooling.
- HA PostgreSQL, PITR, restore drills, multi-zone deployment, mature secret manager/KMS/HSM, WAF/DDoS controls, SIEM, penetration testing, SAST/DAST, and dependency supply-chain controls.
- Table partitioning/archival, read replicas/read models, PgBouncer, autoscaling, dedicated event infrastructure if BullMQ becomes insufficient, and capacity-tested hot-account handling.
- Formal ledger service boundaries only when organizational/scale needs justify them; no premature microservices.
- Accessibility audit, multilingual support, data deletion/anonymization workflows, defined SLOs/on-call/runbooks.

## 21. Risks and Edge Cases

| Risk/edge case                                  | Required mitigation                                                                                                    |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Duplicate Google callback or PIN submit         | Upsert identity, restricted onboarding state, scoped idempotency, unique initial-funding beneficiary                   |
| Google email changes                            | Resolve by provider subject; require explicit verified process to update transfer email and reject uniqueness conflict |
| Same email attached to unexpected subject       | Do not auto-link; safe account-conflict/recovery flow                                                                  |
| Simultaneous devices overspend                  | Lock both wallet rows deterministically and re-check payer after lock                                                  |
| User double-click/network retry                 | Stable client idempotency key and original-result replay                                                               |
| Client times out after DB commit                | Retry/status recovery with same key; do not create a new intent automatically                                          |
| Same idempotency key, different request         | Request fingerprint conflict; no execution                                                                             |
| Worker/Redis unavailable                        | Transfer still commits with outbox; relay retries later; fail closed if rate/PIN controls cannot be enforced           |
| Notification duplicates                         | Unique consumer deduplication key; at-least-once queue processing                                                      |
| Notification missing/delayed                    | Outbox backlog monitoring and recovery; transaction remains visible in history                                         |
| Accept races with decline/cancel/expiry         | Lock/conditional transition from `PENDING`; exactly one terminal outcome                                               |
| Request accepted after expiry                   | Endpoint checks `expires_at` under request lock and transitions to expired                                             |
| Insufficient funds on request acceptance        | Leave request pending and post no financial rows                                                                       |
| Self-transfer/self-request through stale client | Server validates distinct user/wallet IDs inside operation                                                             |
| Amount precision/overflow                       | Decimal string API, BigInt conversion, bounds, DB `BIGINT`, no JS Number arithmetic                                    |
| Unbalanced ledger due to coding error           | Central domain posting function, atomic inserts, invariant test, reconciliation alert                                  |
| Materialized balance drift                      | Same-transaction update, regular reconciliation, rebuild from immutable ledger after controlled investigation          |
| Deadlock/serialization failure                  | Consistent lock order, short transactions, bounded retry under same idempotency key                                    |
| PIN brute force or Redis reset                  | Redis limits plus durable lock timestamp and audit                                                                     |
| PIN reset account takeover                      | Fresh Google authentication, short-lived one-time flow, session revocation and security notification                   |
| Email enumeration                               | Auth requirement, exact search, generic responses, minimal fields, strict rate limits                                  |
| XSS through notes/names                         | Validate length, store plain text, output encode, CSP; never render raw HTML                                           |
| Replica lag                                     | Primary for strong/read-after-write paths; stale-tolerant replicas clearly scoped                                      |
| Hot/system funding account contention           | No mutable balance authorization required for equity; append entries. Partition/optimize only after measurement        |
| User closure with history                       | Freeze wallet, prevent transactions, anonymize profile where allowed, preserve ledger references                       |
| Reversal when recipient spent funds             | No automatic reversal; operator policy and funds check/controlled adjustment required                                  |

### 21.1 Explicit ambiguity resolutions

- **Real-time:** SSE plus persistent notifications is recommended; polling fallback satisfies near-real-time. Financial success never depends on SSE.
- **Balance:** maintain a materialized balance for safe O(1) spending checks while treating the ledger as audit truth. Do not calculate the full ledger on every request.
- **Caching:** no balance cache in MVP. A future cache is derived, versioned, short-lived, and bypassed for spending/read-after-write.
- **Request expiry/cancellation:** both are included. Seven-day expiry and requester cancellation reduce stale requests with minimal complexity.
- **Failed transactions:** pre-commit failures normally appear through idempotency/audit results, not as posted financial transactions. A user-facing failed notification is generated only when useful; never fabricate ledger entries for a failed movement.
- **Framework:** repository's Next.js web app is the React frontend; this does not conflict with the React requirement.
- **Status model:** because posting is synchronous and atomic, committed ledger transactions use `POSTED`; there is no long-lived `PENDING` financial status in MVP. API attempts may be `PROCESSING` in idempotency storage.

## 22. Acceptance Criteria

### 22.1 Authentication and onboarding

- [ ] A first-time user can authenticate with Google only when OIDC claims and verified email are valid.
- [ ] The user cannot access transaction endpoints before PIN setup/onboarding completion.
- [ ] PIN setup rejects non-six-digit, mismatched, and trivial PINs and stores no plaintext PIN/password.
- [ ] Completing onboarding creates exactly one user wallet, one funding transaction, two balanced entries, and a `10,000,000` poisha balance.
- [ ] Repeating callbacks/setup/login does not issue additional funds.
- [ ] Returning active users reach the dashboard without a funding operation.
- [ ] Change/reset follows current-PIN or fresh-Google-auth requirements and revokes sessions as specified.

### 22.2 Balance and transfers

- [ ] Dashboard displays exact BDT balance with a demo label and does not show a false zero while loading.
- [ ] Search finds only an active registered user by normalized email and returns minimal data.
- [ ] Self-transfer, nonexistent recipient, zero/negative/over-limit amount, invalid PIN, locked PIN, and insufficient funds are rejected with no financial change.
- [ ] A successful transfer updates both wallet balances, creates one posted transaction/two balanced entries, and returns a reference/resulting balance in one commit.
- [ ] The sender and recipient each see the same transaction with correct relative direction and counterparty.
- [ ] Duplicate submission with the same key/body yields one transfer and the original response; changed payload yields conflict.
- [ ] Concurrent overspending tests never produce a negative balance or partial ledger.

### 22.3 Money requests

- [ ] A user can create a valid request to a non-self active payer with amount/note and seven-day expiry.
- [ ] Incoming/outgoing lists enforce ownership and show current status.
- [ ] Only payer can accept/decline; only requester can cancel.
- [ ] Accept requires valid PIN, exact request amount, sufficient locked balance, and idempotency, and atomically links one posted payment.
- [ ] Decline/cancel/expiry causes no ledger or balance change.
- [ ] All terminal states are immutable; concurrent terminal actions produce exactly one winner.
- [ ] Failed acceptance from invalid PIN/insufficient funds leaves a non-expired request pending.

### 22.4 History and notifications

- [ ] History supports cursor pagination, required search, date/amount/type/category/direction filters, and newest/oldest sort.
- [ ] Every history/detail response includes reference, amount, direction, parties, timestamp, status, and optional note.
- [ ] Unauthorized transaction details return no data.
- [ ] Required notification types are persisted via idempotent outbox processing.
- [ ] Users can list notifications, see unread count, mark one read, and mark all read.
- [ ] SSE or polling updates the recipient within the near-real-time target under normal conditions; queue delay cannot alter financial state.

### 22.5 Financial integrity and operations

- [ ] All financial writes run on PostgreSQL primary in one transaction and acquire row locks in the documented order.
- [ ] All posted transactions have equal total debits and credits and immutable entries.
- [ ] Initial funding uses the platform equity account; P2P transfers only move value between user liability accounts.
- [ ] Redis is not used to authorize, debit, credit, or persist the authoritative balance.
- [ ] Reconciliation detects injected imbalance/projection drift, records a traceable exception, and alerts without silently editing records.
- [ ] Outbox events commit with business data and survive worker/Redis downtime for later processing.
- [ ] Logs and audits include correlation/reference data but contain no PIN, hash, token, cookie, secret, or unsafe sensitive payload.

### 22.6 UX, security, and quality

- [ ] All named screens work on mobile and desktop with loading, empty, error, and success states.
- [ ] Review/confirmation UI shows exact recipient/requester and amount before PIN entry.
- [ ] Financial success is displayed only after committed API success; ambiguous outcomes recover with the same idempotency key.
- [ ] Authentication, authorization, and transaction confirmation are independently enforced server-side.
- [ ] Configured general/auth/search/PIN/transfer/request rate limits return safe `429`/lock responses.
- [ ] CI passes type checks, lint, build, migrations, and critical integration/concurrency/idempotency/ledger/security tests.

## Appendix A: Delivery Sequence

1. Finalize shared money/error schemas, Prisma models/migrations, constraints, seed the system funding account, and build transaction test helpers.
2. Implement Google OIDC/session lifecycle, restricted onboarding, PIN hashing/rate limits, and exactly-once funding.
3. Implement wallet/ledger domain service, deterministic locking, idempotency, transfer API, and financial invariant/concurrency tests.
4. Implement request state machine and acceptance through the same transfer service.
5. Implement history/detail queries, dashboard, Send/Request/Pending/History UI flows.
6. Implement outbox relay, BullMQ notification consumer, notification APIs/UI, and SSE/polling.
7. Implement PIN change/reset, reconciliation job/CLI, audit/metrics/health, security hardening, and end-to-end demo tests.

## Appendix B: Definition of Done

A feature is done only when its server authorization and validation, database constraints/transaction behavior, idempotency where required, UI states, audit/outbox effects, error mapping, and automated tests are complete. A financial feature is not done if it only changes a balance field, relies on Redis for correctness, lacks concurrent tests, or can acknowledge success before PostgreSQL commit.
