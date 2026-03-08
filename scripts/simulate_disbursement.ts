/**
 * Webhook Disbursement Simulator
 *
 * Usage:
 *   npx tsx scripts/simulate_disbursement.ts <application_id> [scenario]
 *
 * Scenarios:
 *   success   - Sends a successful disbursement webhook (default)
 *   failure   - Sends a failed disbursement webhook, then retries
 *   replay    - Sends the same webhook twice to demonstrate idempotency
 *   full      - Sends 3 failures (exhausts retries) then checks escalation
 */

import { v4 as uuidv4 } from 'uuid';

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

async function sendWebhook(applicationId: string, status: 'success' | 'failure', transactionId?: string) {
  const txnId = transactionId || uuidv4();
  const payload = {
    application_id: applicationId,
    transaction_id: txnId,
    status,
    timestamp: new Date().toISOString(),
  };

  console.log(`\nSending webhook: ${status} (txn: ${txnId})`);
  const res = await fetch(`${BASE_URL}/webhook/disbursement`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const body = await res.json();
  console.log(`Response [${res.status}]:`, JSON.stringify(body, null, 2));
  return { txnId, response: body, statusCode: res.status };
}

async function getApplicationStatus(applicationId: string) {
  const res = await fetch(`${BASE_URL}/applications/${applicationId}`);
  const body = await res.json();
  console.log(`\nApplication status: ${(body as any).status}`);
  return body;
}

async function main() {
  const applicationId = process.argv[2];
  const scenario = process.argv[3] || 'success';

  if (!applicationId) {
    console.error('Usage: npx tsx scripts/simulate_disbursement.ts <application_id> [success|failure|replay|full]');
    process.exit(1);
  }

  console.log(`\n=== Disbursement Simulation: ${scenario} ===`);
  console.log(`Application: ${applicationId}`);

  switch (scenario) {
    case 'success': {
      await sendWebhook(applicationId, 'success');
      await getApplicationStatus(applicationId);
      break;
    }

    case 'failure': {
      await sendWebhook(applicationId, 'failure');
      await getApplicationStatus(applicationId);
      break;
    }

    case 'replay': {
      const { txnId } = await sendWebhook(applicationId, 'success');
      console.log('\n--- Replaying same webhook ---');
      await sendWebhook(applicationId, 'success', txnId);
      await getApplicationStatus(applicationId);
      break;
    }

    case 'full': {
      // Send 3 failures to exhaust retries
      for (let i = 1; i <= 3; i++) {
        console.log(`\n--- Attempt ${i}/3 ---`);
        await sendWebhook(applicationId, 'failure');
        await getApplicationStatus(applicationId);
      }
      console.log('\nAfter 3 failures, application should be escalated to flagged_for_review');
      await getApplicationStatus(applicationId);
      break;
    }

    default:
      console.error(`Unknown scenario: ${scenario}`);
      process.exit(1);
  }
}

main().catch((err) => {
  console.error('Simulation error:', err);
  process.exit(1);
});
