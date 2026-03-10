import { v4 as uuidv4 } from 'uuid';
import { getDb, saveDb } from '../database/connection';
import { config } from '../config';
import { transition } from './state-machine.service';
import { WebhookReplayError, NotFoundError } from '../errors';

export interface WebhookPayload {
  application_id: string;
  transaction_id: string;
  status: 'success' | 'failure';
  timestamp: string;
}

export async function processWebhook(payload: WebhookPayload) {
  const db = await getDb();

  // Check for webhook replay (idempotency)
  const existing = db.exec(
    `SELECT id FROM webhook_events WHERE transaction_id = ?`,
    [payload.transaction_id]
  );

  if (existing.length > 0 && existing[0].values.length > 0) {
    throw new WebhookReplayError(payload.transaction_id);
  }

  // Verify application exists
  const appResult = db.exec(
    `SELECT status, retry_count FROM applications WHERE id = ?`,
    [payload.application_id]
  );

  if (appResult.length === 0 || appResult[0].values.length === 0) {
    throw new NotFoundError('Application', payload.application_id);
  }

  const currentStatus = appResult[0].values[0][0] as string;
  const retryCount = appResult[0].values[0][1] as number;

  // Record the webhook event
  const webhookId = uuidv4();
  db.run(
    `INSERT INTO webhook_events (id, application_id, transaction_id, status, timestamp)
     VALUES (?, ?, ?, ?, ?)`,
    [webhookId, payload.application_id, payload.transaction_id, payload.status, payload.timestamp]
  );
  saveDb();

  if (payload.status === 'success') {
    // Transition to disbursed
    await transition({
      applicationId: payload.application_id,
      targetState: 'disbursed',
      eventType: 'disbursement_success',
      details: { transaction_id: payload.transaction_id },
    });
  } else {
    // Failure
    const retryId = uuidv4();
    const maxAttempts = config.disbursement.maxRetryAttempts;
    const shouldEscalate = retryCount % maxAttempts === maxAttempts - 1;

    await transition({
      applicationId: payload.application_id,
      targetState: 'disbursement_failed',
      eventType: 'disbursement_failed',
      retryId,
      details: {
        transaction_id: payload.transaction_id,
        retry_count: retryCount,
      },
    });

    if (shouldEscalate) {
      // Max retries exceeded — escalate to manual review (don't increment retry_count)
      await transition({
        applicationId: payload.application_id,
        targetState: 'flagged_for_review',
        eventType: 'max_retries_exceeded',
        flaggedReason: 'max_retries_exceeded',
        details: {
          retry_count: retryCount,
          max_attempts: maxAttempts,
        },
      });
    } else {
      // Increment retry count and auto-retry
      db.run(
        `UPDATE applications SET retry_count = retry_count + 1, updated_at = datetime('now') WHERE id = ?`,
        [payload.application_id]
      );
      saveDb();

      await transition({
        applicationId: payload.application_id,
        targetState: 'disbursement_queued',
        eventType: 'disbursement_retry',
        retryId,
        details: {
          attempt: retryCount + 2,
          max_attempts: maxAttempts,
        },
      });
    }
  }

  return { processed: true, status: payload.status };
}

export async function checkTimeouts(): Promise<string[]> {
  const db = await getDb();
  const timeoutMs = config.disbursement.timeoutMs;
  const timeoutSeconds = timeoutMs / 1000;

  const result = db.exec(
    `SELECT id FROM applications
     WHERE status = 'disbursement_queued'
     AND updated_at < datetime('now', '-' || ? || ' seconds')`,
    [timeoutSeconds.toString()]
  );

  if (result.length === 0 || result[0].values.length === 0) {
    return [];
  }

  const timedOutIds: string[] = [];

  for (const row of result[0].values) {
    const appId = row[0] as string;
    try {
      await transition({
        applicationId: appId,
        targetState: 'flagged_for_review',
        eventType: 'disbursement_timeout',
        flaggedReason: 'disbursement_timeout',
        details: { timeout_ms: timeoutMs },
      });
      timedOutIds.push(appId);
    } catch {
      // If transition fails, skip
    }
  }

  return timedOutIds;
}

let timeoutInterval: ReturnType<typeof setInterval> | null = null;

export function startTimeoutChecker(): void {
  if (timeoutInterval) return;
  timeoutInterval = setInterval(async () => {
    try {
      await checkTimeouts();
    } catch {
      // Silently continue
    }
  }, config.disbursement.timeoutCheckIntervalMs);
}

export function stopTimeoutChecker(): void {
  if (timeoutInterval) {
    clearInterval(timeoutInterval);
    timeoutInterval = null;
  }
}

