/**
 * Request correlation id helpers.
 *
 * The `req_<random>` id is generated per-request (see
 * `apps/api/src/middleware/request-id.ts`) and echoed in every API response's
 * `meta.requestId` so logs, errors, and outbound calls can be correlated.
 *
 * Part 1 of the implementation roadmap lists a `request-id.ts` util module; the
 * actual Express middleware lives in `apps/api/src/middleware/request-id.ts`.
 */
export { generateRequestId, REQUEST_ID_RE } from './reference.js';
