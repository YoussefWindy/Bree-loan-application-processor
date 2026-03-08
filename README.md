# AI-Powered Loan Application Processor

A backend system that processes loan applications using a configurable scoring engine, enforced state machine, webhook-based disbursement flow, and duplicate prevention.

## Quick Start

```bash
npm install
npm start        # Starts server on port 3000
npm test         # Runs test suite (59 tests)
npm run dev      # Starts with file watching
```

## Architecture

```
src/
  config.ts                   # All configurable values (weights, thresholds, timeouts)
  database/
    connection.ts             # sql.js database singleton + schema initialization
    schema.sql                # Table definitions
  errors/index.ts             # Typed error classes
  services/
    scoring.service.ts        # 5-factor scoring engine
    state-machine.service.ts  # Enforced state transitions + audit logging
    application.service.ts    # Orchestration (submit, score, review)
    disbursement.service.ts   # Webhook processing, retry logic, timeout checker
  routes/
    application.routes.ts     # POST /applications, GET /applications/:id
    admin.routes.ts           # Admin endpoints (basic auth protected)
    webhook.routes.ts         # POST /webhook/disbursement
  middleware/
    error-handler.ts          # Maps typed errors to HTTP responses
    basic-auth.ts             # Admin authentication
```

## API Endpoints

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/applications` | None | Submit loan application |
| GET | `/applications/:id` | None | Get application status + score |
| GET | `/admin/applications` | Basic | List applications (`?status=flagged_for_review`) |
| GET | `/admin/applications/:id` | Basic | Full detail with audit log |
| POST | `/admin/applications/:id/review` | Basic | Approve/deny/partially approve |
| POST | `/webhook/disbursement` | None | Receive disbursement callbacks |
| GET | `/admin/check-timeouts` | Basic | Manually trigger timeout check |
| GET | `/health` | None | Health check |

Admin credentials default to `admin:password` (configurable via `.env`).

## Scoring Engine

Five weighted factors produce a 0-100 score:

| Factor | Weight | Description |
|--------|--------|-------------|
| Income Verification | 30% | Compares documented vs stated income |
| Income Level | 25% | Is monthly income >= 3x loan amount? (binary) |
| Account Stability | 20% | Ending balance, overdrafts, consistent deposits |
| Employment Status | 15% | Employed (15pts), self-employed (10pts), unemployed (0pts) |
| Debt-to-Income | 10% | Linear inverse of withdrawals/deposits ratio |

**Decision thresholds** (configurable in `config.ts`):
- >= 75: Auto-approve (queued for disbursement)
- 50-74: Flagged for manual review
- < 50: Auto-deny

## State Machine

```
submitted → processing → approved → disbursement_queued → disbursed
                       → denied (terminal)
                       → flagged_for_review → approved → disbursement_queued
                                            → denied
                                            → partially_approved → disbursement_queued
         disbursement_queued → disbursement_failed → disbursement_queued (retry)
                                                   → flagged_for_review (max retries)
         disbursement_queued → flagged_for_review (timeout)
```

All transitions are config-driven and validated. Invalid transitions return 409 with `InvalidStateTransitionError`.

## Design Decisions

### 1. Income Verification Tolerance (Deliberate Ambiguity)

The spec's "10% tolerance" is intentionally ambiguous. I chose **asymmetric tolerance**:
- **10% above**: Documented income exceeding stated by up to 10% is acceptable (applicant was conservative)
- **5% below**: Documented income below stated by up to 5% is acceptable (minor timing differences)
- Beyond these thresholds, the score declines linearly to 0 at 50% deviation

Rationale: Overstating income is riskier than understating. A stricter downward tolerance catches income inflation.

### 2. Null/Missing Data

Null financial fields score at **49%** of their factor weight. This is just below the midpoint, reflecting slight negative bias while still allowing applications into the review band when other factors are strong. This is necessary because Scenario 5 (Carol Tester) has all null docs but should flag for review, not auto-deny.

### 3. Retry Idempotency vs Audit Trail (Deliberate Conflict)

The spec creates a tension: webhooks must be idempotent, but each retry needs a unique audit event.

**Resolution**: Two separate concepts:
- **Webhook replay** (same `transaction_id`): Idempotent — returns 200, no state change
- **Disbursement retry** (new `transaction_id` + unique `retry_id`): Creates new audit event

### 4. Disbursement Failure Escalation

After exhausting all retry attempts (default: 3), or when a disbursement times out, the application transitions to `flagged_for_review` for human intervention. A background `setInterval` job checks for timed-out disbursements.

### 5. Email Normalization

Emails are lowercased and trimmed before storage and duplicate checking to prevent trivial bypasses.

## Configuration

All values are configurable via environment variables or `src/config.ts`:

```
PORT=3000
ADMIN_USERNAME=admin
ADMIN_PASSWORD=password
DB_PATH=./loan_processor.db
DISBURSEMENT_TIMEOUT_MS=1800000    # 30 minutes
DUPLICATE_WINDOW_MS=300000          # 5 minutes
MAX_RETRY_ATTEMPTS=3
TIMEOUT_CHECK_INTERVAL_MS=30000     # 30 seconds
```

## Testing

```bash
npm test
```

59 tests across 3 suites:
- **scoring.test.ts**: All 6 PDF scenarios + exact score verification + edge cases
- **state-machine.test.ts**: Valid/invalid transitions, error details
- **integration.test.ts**: End-to-end flows (submit, duplicate, review, webhooks, retries, escalation)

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
