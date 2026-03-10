import request from 'supertest';
import app from '../src/app';
import { resetDb, closeDb } from '../src/database/connection';
import { scenarios } from './test-data';

const adminAuth = Buffer.from('admin:password').toString('base64');

beforeEach(async () => {
  await resetDb();
});

afterAll(() => {
  closeDb();
});

describe('Application Submission', () => {
  it('submits and auto-approves a strong application (Scenario 1)', async () => {
    const res = await request(app)
      .post('/applications')
      .send(scenarios.scenario1_jane_1500.input)
      .expect(201);

    expect(res.body.status).toBe('disbursement_queued');
    expect(res.body.score).toBeCloseTo(97.5, 1);
  });

  it('submits and auto-denies a weak application (Scenario 2)', async () => {
    const res = await request(app)
      .post('/applications')
      .send(scenarios.scenario2_bob_2000.input)
      .expect(201);

    expect(res.body.status).toBe('denied');
    expect(res.body.score).toBeCloseTo(48.85, 1);
  });

  it('submits and flags for review (Scenario 3)', async () => {
    const res = await request(app)
      .post('/applications')
      .send(scenarios.scenario3_bob_300.input)
      .expect(201);

    expect(res.body.status).toBe('flagged_for_review');
    expect(res.body.flagged_reason).toBe('score_review');
    expect(res.body.score).toBeCloseTo(73.85, 1);
  });

  it('returns validation error for missing fields', async () => {
    const res = await request(app)
      .post('/applications')
      .send({ applicant_name: 'Test' })
      .expect(400);

    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('Duplicate Prevention', () => {
  it('rejects duplicate application (same email + amount within window)', async () => {
    await request(app)
      .post('/applications')
      .send(scenarios.scenario1_jane_1500.input)
      .expect(201);

    const res = await request(app)
      .post('/applications')
      .send(scenarios.scenario1_jane_1500.input)
      .expect(409);

    expect(res.body.error.code).toBe('DUPLICATE_APPLICATION');
    expect(res.body.error.existing_application_id).toBeDefined();
  });

  it('allows same email with different loan amount', async () => {
    await request(app)
      .post('/applications')
      .send(scenarios.scenario1_jane_1500.input)
      .expect(201);

    const differentAmount = {
      ...scenarios.scenario1_jane_1500.input,
      loan_amount: 2000,
    };
    await request(app)
      .post('/applications')
      .send(differentAmount)
      .expect(201);
  });
});

describe('Application Retrieval', () => {
  it('retrieves application by ID', async () => {
    const submit = await request(app)
      .post('/applications')
      .send(scenarios.scenario1_jane_1500.input)
      .expect(201);

    const res = await request(app)
      .get(`/applications/${submit.body.id}`)
      .expect(200);

    expect(res.body.id).toBe(submit.body.id);
    expect(res.body.score_breakdown).toBeDefined();
  });

  it('returns 404 for non-existent application', async () => {
    await request(app)
      .get('/applications/nonexistent-id')
      .expect(404);
  });
});

describe('Admin Endpoints', () => {
  it('requires authentication', async () => {
    await request(app)
      .get('/admin/applications')
      .expect(401);
  });

  it('lists applications with auth', async () => {
    await request(app)
      .post('/applications')
      .send(scenarios.scenario1_jane_1500.input);

    const res = await request(app)
      .get('/admin/applications')
      .set('Authorization', `Basic ${adminAuth}`)
      .expect(200);

    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThan(0);
  });

  it('filters by status', async () => {
    await request(app)
      .post('/applications')
      .send(scenarios.scenario3_bob_300.input);

    const res = await request(app)
      .get('/admin/applications?status=flagged_for_review')
      .set('Authorization', `Basic ${adminAuth}`)
      .expect(200);

    expect(res.body.every((a: any) => a.status === 'flagged_for_review')).toBe(true);
  });

  it('gets application detail with audit log', async () => {
    const submit = await request(app)
      .post('/applications')
      .send(scenarios.scenario1_jane_1500.input);

    const res = await request(app)
      .get(`/admin/applications/${submit.body.id}`)
      .set('Authorization', `Basic ${adminAuth}`)
      .expect(200);

    expect(res.body.audit_log).toBeDefined();
    expect(res.body.audit_log.length).toBeGreaterThan(0);
  });
});

describe('Admin Review', () => {
  it('approves a flagged application and queues disbursement', async () => {
    const submit = await request(app)
      .post('/applications')
      .send(scenarios.scenario3_bob_300.input);

    expect(submit.body.status).toBe('flagged_for_review');

    const res = await request(app)
      .post(`/admin/applications/${submit.body.id}/review`)
      .set('Authorization', `Basic ${adminAuth}`)
      .send({ decision: 'approved', note: 'Looks good on manual review' })
      .expect(200);

    expect(res.body.status).toBe('disbursement_queued');
  });

  it('denies a flagged application', async () => {
    const submit = await request(app)
      .post('/applications')
      .send(scenarios.scenario3_bob_300.input);

    const res = await request(app)
      .post(`/admin/applications/${submit.body.id}/review`)
      .set('Authorization', `Basic ${adminAuth}`)
      .send({ decision: 'denied', note: 'Insufficient documentation' })
      .expect(200);

    expect(res.body.status).toBe('denied');
  });

  /*it('partially approves with reduced amount', async () => {
    const submit = await request(app)
      .post('/applications')
      .send(scenarios.scenario3_bob_300.input);

    const res = await request(app)
      .post(`/admin/applications/${submit.body.id}/review`)
      .set('Authorization', `Basic ${adminAuth}`)
      .send({ decision: 'partially_approved', note: 'Reduced amount', approved_loan_amount: 150 })
      .expect(200);

    expect(res.body.status).toBe('disbursement_queued');
    expect(res.body.approved_loan_amount).toBe(150);
  });*/

  it('rejects review of non-flagged application', async () => {
    const submit = await request(app)
      .post('/applications')
      .send(scenarios.scenario2_bob_2000.input);

    expect(submit.body.status).toBe('denied');

    const res = await request(app)
      .post(`/admin/applications/${submit.body.id}/review`)
      .set('Authorization', `Basic ${adminAuth}`)
      .send({ decision: 'approved' })
      .expect(400);

    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('Webhook Disbursement', () => {
  it('processes successful disbursement', async () => {
    const submit = await request(app)
      .post('/applications')
      .send(scenarios.scenario1_jane_1500.input);

    expect(submit.body.status).toBe('disbursement_queued');

    const res = await request(app)
      .post('/webhook/disbursement')
      .send({
        application_id: submit.body.id,
        transaction_id: 'txn-001',
        status: 'success',
        timestamp: new Date().toISOString(),
      })
      .expect(200);

    expect(res.body.processed).toBe(true);

    // Verify status changed
    const app2 = await request(app)
      .get(`/applications/${submit.body.id}`)
      .expect(200);
    expect(app2.body.status).toBe('disbursed');
  });

  it('handles webhook replay idempotently', async () => {
    const submit = await request(app)
      .post('/applications')
      .send(scenarios.scenario1_jane_1500.input);

    const webhookPayload = {
      application_id: submit.body.id,
      transaction_id: 'txn-replay-001',
      status: 'success',
      timestamp: new Date().toISOString(),
    };

    // First call
    await request(app)
      .post('/webhook/disbursement')
      .send(webhookPayload)
      .expect(200);

    // Replay — should return 200 with already_processed
    const replay = await request(app)
      .post('/webhook/disbursement')
      .send(webhookPayload)
      .expect(200);

    expect(replay.body.status).toBe('already_processed');
  });

  it('handles failure with auto-retry', async () => {
    const submit = await request(app)
      .post('/applications')
      .send(scenarios.scenario1_jane_1500.input);

    // Send failure webhook
    await request(app)
      .post('/webhook/disbursement')
      .send({
        application_id: submit.body.id,
        transaction_id: 'txn-fail-001',
        status: 'failure',
        timestamp: new Date().toISOString(),
      })
      .expect(200);

    // Should be back in disbursement_queued (auto-retry)
    const check = await request(app)
      .get(`/applications/${submit.body.id}`)
      .expect(200);
    expect(check.body.status).toBe('disbursement_queued');
    expect(check.body.retry_count).toBe(1);
  });

  it('escalates to flagged_for_review after max retries with flagged_reason', async () => {
    const submit = await request(app)
      .post('/applications')
      .send(scenarios.scenario1_jane_1500.input);

    // Send 3 failure webhooks (max retries)
    for (let i = 1; i <= 3; i++) {
      await request(app)
        .post('/webhook/disbursement')
        .send({
          application_id: submit.body.id,
          transaction_id: `txn-fail-${i}`,
          status: 'failure',
          timestamp: new Date().toISOString(),
        })
        .expect(200);
    }

    // Should be flagged_for_review with reason after exhausting retries
    const check = await request(app)
      .get(`/applications/${submit.body.id}`)
      .expect(200);
    expect(check.body.status).toBe('flagged_for_review');
    expect(check.body.flagged_reason).toBe('max_retries_exceeded');
  });
});

describe('Invalid State Transitions', () => {
  it('rejects invalid transition via webhook on denied app', async () => {
    const submit = await request(app)
      .post('/applications')
      .send(scenarios.scenario2_bob_2000.input);

    expect(submit.body.status).toBe('denied');

    const res = await request(app)
      .post('/webhook/disbursement')
      .send({
        application_id: submit.body.id,
        transaction_id: 'txn-invalid-001',
        status: 'success',
        timestamp: new Date().toISOString(),
      })
      .expect(409);

    expect(res.body.error.code).toBe('INVALID_STATE_TRANSITION');
  });
});
