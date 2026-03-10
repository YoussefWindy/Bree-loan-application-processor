import { v4 as uuidv4 } from 'uuid';
import { getDb, saveDb } from '../database/connection';
import { config } from '../config';
import { InvalidStateTransitionError } from '../errors';

export function validateTransition(currentState: string, targetState: string): void {
  const allowedTargets = config.stateTransitions[currentState];
  if (!allowedTargets || !allowedTargets.includes(targetState)) {
    throw new InvalidStateTransitionError(currentState, targetState);
  }
}

export interface TransitionOptions {
  applicationId: string;
  targetState: string;
  eventType: string;
  details?: Record<string, unknown>;
  retryId?: string;
  flaggedReason?: string;
}

export async function transition(opts: TransitionOptions): Promise<string> {
  const db = await getDb();

  const row = db.exec(
    `SELECT status FROM applications WHERE id = ?`,
    [opts.applicationId]
  );

  if (row.length === 0 || row[0].values.length === 0) {
    throw new Error(`Application '${opts.applicationId}' not found`);
  }

  const currentState = row[0].values[0][0] as string;
  validateTransition(currentState, opts.targetState);

  // Update application status (and flagged_reason if transitioning to flagged_for_review)
  if (opts.targetState === 'flagged_for_review' && opts.flaggedReason) {
    db.run(
      `UPDATE applications SET status = ?, flagged_reason = ?, updated_at = datetime('now') WHERE id = ?`,
      [opts.targetState, opts.flaggedReason, opts.applicationId]
    );
  } else if (currentState === 'flagged_for_review' && opts.targetState !== 'flagged_for_review') {
    // Clear flagged_reason and advance retry_count when leaving flagged_for_review
    db.run(
      `UPDATE applications SET status = ?, flagged_reason = NULL, retry_count = retry_count + 1, updated_at = datetime('now') WHERE id = ?`,
      [opts.targetState, opts.applicationId]
    );
  } else {
    db.run(
      `UPDATE applications SET status = ?, updated_at = datetime('now') WHERE id = ?`,
      [opts.targetState, opts.applicationId]
    );
  }

  // Create audit log entry
  const auditId = uuidv4();
  db.run(
    `INSERT INTO audit_log (id, application_id, event_type, from_status, to_status, details, retry_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      auditId,
      opts.applicationId,
      opts.eventType,
      currentState,
      opts.targetState,
      opts.details ? JSON.stringify(opts.details) : null,
      opts.retryId || null,
    ]
  );

  saveDb();
  return currentState;
}
