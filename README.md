# AI-Powered Loan Application Processor

A backend system that processes loan applications using a configurable scoring engine, enforced state machine, webhook-based disbursement flow, and duplicate prevention — all with a full audit trail.

## Quick Start

```bash
npm install
npm run dev      # starts on http://localhost:3000 with hot reload
npm test         # runs the full test suite (56 tests)
npm start        # starts without file watching
```

## Architecture

```
backend/
├── src/
│   ├── index.ts                    # Entry point, starts server + timeout checker
│   ├── app.ts                      # Express app setup, middleware, route mounting
│   ├── config.ts                   # All configurable parameters (single source of truth)
│   ├── database/
│   │   ├── connection.ts           # sql.js initialization, persistence, migrations
│   │   └── schema.sql              # Table definitions + indexes
│   ├── errors/
│   │   └── index.ts                # Typed error classes
│   ├── middleware/
│   │   ├── basic-auth.ts           # Admin route authentication
│   │   └── error-handler.ts        # Global error → HTTP response mapping
│   ├── routes/
│   │   ├── application.routes.ts   # POST /applications, GET /applications/:id
│   │   ├── admin.routes.ts         # GET/POST /admin/* (protected)
│   │   └── webhook.routes.ts       # POST /webhook/disbursement
│   └── services/
│       ├── scoring.service.ts      # 5-factor scoring engine
│       ├── state-machine.service.ts# Config-driven state transitions + audit logging
│       ├── application.service.ts  # Submit, lookup, review, audit log queries
│       └── disbursement.service.ts # Webhook processing, retries, timeout checker
├── tests/
│   ├── test-data.ts                # 6 scenarios from the spec
│   ├── scoring.test.ts             # Scoring engine unit tests
│   ├── state-machine.test.ts       # Transition validation tests
│   └── integration.test.ts         # Full API integration tests
└── scripts/
    └── simulate_disbursement.ts    # CLI webhook simulator
```

## API Endpoints

### Application Endpoints

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `POST` | `/applications` | None | Submit a new loan application |
| `GET` | `/applications/:id` | None | Retrieve application by ID |

### Webhook Endpoint

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `POST` | `/webhook/disbursement` | None | Receive disbursement status callback |

**Payload:**
```json
{
  "application_id": "uuid",
  "transaction_id": "txn_456",
  "status": "success | failure",
  "timestamp": "2026-01-15T10:30:00Z"
}
```

### Admin Endpoints (Basic Auth)

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/admin/applications` | List all applications (optional `?status=` filter) |
| `GET` | `/admin/applications/:id` | Full detail including score breakdown and audit log |
| `POST` | `/admin/applications/:id/review` | Approve, deny, or partially approve a flagged application |
| `POST` | `/admin/applications/:id/reprocess` | Attempt to reprocess an application (for demo/testing) |
| `GET` | `/admin/audit-log` | Global audit trail (optional `?application_id=` filter) |
| `GET` | `/admin/check-timeouts` | Manually trigger the disbursement timeout check |

Admin credentials default to `admin` / `password` (configurable via env vars).

## Scoring Engine

Five weighted factors produce a 0–100 score:

| Factor | Weight | Criteria |
|--------|--------|----------|
| Income Verification | 30% | Does documented income match stated income within tolerance? |
| Income Level | 25% | Is monthly income >= 3x the requested loan amount? |
| Account Stability | 20% | Positive balance (7pts) + no overdrafts (7pts) + consistent deposits (6pts) |
| Employment Status | 15% | Employed = 15pts, self-employed = 10pts, unemployed = 0pts |
| Debt-to-Income | 10% | `(1 - withdrawals/deposits) * 100` — lower ratio scores higher |

### Decision Thresholds

| Score | Decision |
|-------|----------|
| >= 75 | Auto-approve (queued for disbursement) |
| 50–74 | Flag for manual review |
| < 50 | Auto-deny |

All weights, thresholds, and point values are configurable in `config.ts`.

## Design Decisions

### 1. Income Verification Tolerance (Deliberate Ambiguity)

The spec's "10% tolerance" is intentionally ambiguous. I chose **asymmetric boolean tolerance**:

- **10% above**: Documented income exceeding stated by up to 10% is acceptable (applicant was conservative)
- **5% below**: Documented income falling below stated by up to 5% is acceptable (minor timing differences)
- **Boolean outcome**: Within tolerance → full 30 points. Outside tolerance → 0 points. No partial credit.

**Rationale:** Overstating income is the primary fraud vector in lending. An applicant who claims $5,000/month but documents show $4,800 (4% gap) is within normal payroll variation. But someone claiming $10,000 and documenting $1,400 is clearly misrepresenting — that should score zero, not some partial amount proportional to the gap. A binary pass/fail check creates a clear boundary that maps directly to real-world underwriting decisions: either the income is verified or it isn't.

The stricter downward tolerance (5% vs 10%) reflects that overstating income poses higher default risk than understating it.

### 2. Null/Missing Data

Null financial fields score at **49%** of their factor weight (configurable via `config.scoring.nullScore`). This places incomplete applications just below the auto-deny threshold when all factors are null, but allows them into the review band when other factors are strong.

This is necessary because Scenario 5 (Carol Tester — all null financial docs) should flag for review (~69.4), not auto-deny. The 49% null score combined with her strong employment (15pts) and high income-to-loan ratio (25pts) pushes her above the 50-point review threshold.

### 3. Webhook Idempotency vs Audit Trail

The spec creates a tension: webhooks must be idempotent, but each retry needs a unique audit event.

**Resolution — two separate concepts:**
- **Webhook replay** (same `transaction_id`): Idempotent — returns HTTP 200, no state change, no error
- **Disbursement retry** (new `transaction_id` + unique `retry_id`): Creates a new audit event

The `webhook_events` table enforces uniqueness on `transaction_id`. Retries from the payment processor arrive with fresh transaction IDs and are processed normally.

### 4. Disbursement Failure Escalation

After 3 consecutive failures (configurable), the application escalates from `disbursement_failed` to `flagged_for_review` with reason `max_retries_exceeded`. A background `setInterval` checker also flags applications stuck in `disbursement_queued` past the timeout window (default: 30 minutes) with reason `disbursement_timeout`.

### 5. `flagged_reason` Field

When an application enters `flagged_for_review`, the reason is recorded to distinguish between different escalation paths:

| Reason | Trigger |
|--------|---------|
| `score_review` | Scoring engine returned a score in the 50–74 range |
| `max_retries_exceeded` | Disbursement webhook failed 3 consecutive times |
| `disbursement_timeout` | No webhook response within the configured timeout window |

### 6. Email Normalization

Emails are lowercased and trimmed before storage and duplicate checking to prevent trivial bypasses like `Jane@Example.com` vs `jane@example.com`.

## State Machine

```
submitted ──► processing ──┬──► approved ────────► disbursement_queued ──┬──► disbursed
                           │                                             │
                           ├──► denied                                   ├──► disbursement_failed ──► disbursement_queued (retry)
                           │                                             │
                           └──► flagged_for_review ──┬──► approved       └──► flagged_for_review (escalation)
                                                     ├──► denied
                                                     └──► partially_approved ──► disbursement_queued
```

All valid transitions are declared in `config.stateTransitions`. Any invalid transition (e.g. `denied → processing`) throws `InvalidStateTransitionError` (HTTP 409). Every transition is recorded in the `audit_log` table with `from_status`, `to_status`, `event_type`, and optional `details` JSON.

### `partially_approved` State

An admin reviewer can partially approve a flagged application by providing a reduced `approved_loan_amount`. The transition `flagged_for_review → partially_approved` feeds into the same disbursement flow as a full approval.

## Duplicate Prevention

Same `email` + same `loan_amount` within a 5-minute window (configurable) is rejected with HTTP 409, returning the existing application's ID. This prevents accidental double-submissions while still allowing the same person to apply for different loan amounts.

## Typed Error Classes

| Class | HTTP | Code |
|-------|------|------|
| `ValidationError` | 400 | `VALIDATION_ERROR` |
| `NotFoundError` | 404 | `NOT_FOUND` |
| `InvalidStateTransitionError` | 409 | `INVALID_STATE_TRANSITION` |
| `DuplicateApplicationError` | 409 | `DUPLICATE_APPLICATION` |
| `WebhookReplayError` | 200 | `WEBHOOK_REPLAY` |

All errors return structured JSON with a `code`, `message`, and error-specific fields:
```json
{
  "error": {
    "code": "INVALID_STATE_TRANSITION",
    "message": "Invalid state transition from 'denied' to 'processing'",
    "current_state": "denied",
    "target_state": "processing"
  }
}
```

## Configuration

All values live in `config.ts` and can be overridden via environment variables:

| Env Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | Server port |
| `DB_PATH` | `./loan_processor.db` | SQLite database file path |
| `ADMIN_USERNAME` | `admin` | Basic auth username |
| `ADMIN_PASSWORD` | `password` | Basic auth password |
| `MAX_RETRY_ATTEMPTS` | `3` | Disbursement failures before escalation |
| `DISBURSEMENT_TIMEOUT_MS` | `1800000` (30min) | Time before flagging a stalled disbursement |
| `TIMEOUT_CHECK_INTERVAL_MS` | `30000` (30s) | How often to check for timed-out disbursements |
| `DUPLICATE_WINDOW_MS` | `300000` (5min) | Duplicate detection time window |

## Testing

```bash
npm test
```

56 tests across three suites:

- **scoring.test.ts** — All 6 spec scenarios produce expected scores and decisions, plus edge cases (all-null data, boundary thresholds, income tolerance boundaries)
- **state-machine.test.ts** — Every valid transition succeeds, every invalid transition throws `INVALID_STATE_TRANSITION`, audit log entries are created correctly
- **integration.test.ts** — Full API flows: submit → score → webhook → disburse, admin review with partial approval, duplicate prevention, webhook idempotency, retry escalation, validation errors, flagged_reason assertions

Tests use an in-memory SQLite database (reset between suites) — no filesystem state, fully isolated.

## Webhook Simulator

```bash
npm run simulate -- <application_id> [success|failure|replay|full]
```

- `success`: Sends successful disbursement webhook
- `failure`: Sends failed webhook (triggers auto-retry)
- `replay`: Sends same webhook twice (demonstrates idempotency)
- `full`: Sends 3 failures to demonstrate max-retry escalation

## Production Considerations

This take-home uses SQLite and REST for simplicity. For production scale:

- **Database**: PostgreSQL with proper transactions, connection pooling, and advisory locks for duplicate prevention
- **API**: gRPC for internal services, REST/GraphQL for external consumers
- **Architecture**: Event-driven microservices (scoring, disbursement, notifications as separate services)
- **Money**: Integer cents or decimal types instead of floating-point
- **Timeout checker**: Dedicated worker process or message queue (e.g., Bull/BullMQ) instead of `setInterval`
- **Auth**: JWT/OAuth2 instead of basic auth
- **Observability**: Structured logging, distributed tracing, metrics
