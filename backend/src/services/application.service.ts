import { v4 as uuidv4 } from 'uuid';
import { getDb, saveDb } from '../database/connection';
import { config } from '../config';
import { calculateScore, ScoreBreakdown } from './scoring.service';
import { transition } from './state-machine.service';
import { DuplicateApplicationError, NotFoundError, ValidationError } from '../errors';

export interface SubmitApplicationInput {
  applicant_name: string;
  email: string;
  loan_amount: number;
  stated_monthly_income: number;
  employment_status: string;
  documented_monthly_income?: number | null;
  bank_ending_balance?: number | null;
  bank_has_overdrafts?: boolean | null;
  bank_has_consistent_deposits?: boolean | null;
  monthly_withdrawals?: number | null;
  monthly_deposits?: number | null;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function validateInput(input: SubmitApplicationInput): void {
  const errors: Record<string, string> = {};

  if (!input.applicant_name || typeof input.applicant_name !== 'string' || !input.applicant_name.trim()) {
    errors.applicant_name = 'is required';
  }
  if (!input.email || typeof input.email !== 'string' || !input.email.trim()) {
    errors.email = 'is required';
  }
  if (typeof input.loan_amount !== 'number' || input.loan_amount <= 0) {
    errors.loan_amount = 'must be a positive number';
  }
  if (typeof input.stated_monthly_income !== 'number' || input.stated_monthly_income <= 0) {
    errors.stated_monthly_income = 'must be a positive number';
  }
  if (!input.employment_status || typeof input.employment_status !== 'string') {
    errors.employment_status = 'is required';
  } else {
    const normalized = input.employment_status.toLowerCase().replace(/[_-]/g, '');
    if (!['employed', 'selfemployed', 'unemployed'].includes(normalized)) {
      errors.employment_status = 'must be one of: employed, self-employed, unemployed';
    }
  }

  if (Object.keys(errors).length > 0) {
    throw new ValidationError(errors);
  }
}

function checkDuplicate(email: string, loanAmount: number): void {
  // We need synchronous access but sql.js works synchronously once initialized.
  // This function must be called with an already-initialized db.
  // We'll handle this by making it async and getting db inside.
}

export async function submitApplication(input: SubmitApplicationInput) {
  validateInput(input);

  const db = await getDb();
  const normalizedEmail = normalizeEmail(input.email);

  // Check for duplicates within the configured window
  const windowMs = config.duplicatePrevention.windowMs;
  const windowSeconds = windowMs / 1000;
  const dupeCheck = db.exec(
    `SELECT id FROM applications
     WHERE email = ? AND loan_amount = ?
     AND created_at > datetime('now', '-' || ? || ' seconds')
     ORDER BY created_at DESC LIMIT 1`,
    [normalizedEmail, input.loan_amount, windowSeconds.toString()]
  );

  if (dupeCheck.length > 0 && dupeCheck[0].values.length > 0) {
    throw new DuplicateApplicationError(dupeCheck[0].values[0][0] as string);
  }

  // Create the application
  const id = uuidv4();
  const bankHasOverdrafts = input.bank_has_overdrafts === null || input.bank_has_overdrafts === undefined
    ? null
    : input.bank_has_overdrafts ? 1 : 0;
  const bankHasConsistentDeposits = input.bank_has_consistent_deposits === null || input.bank_has_consistent_deposits === undefined
    ? null
    : input.bank_has_consistent_deposits ? 1 : 0;

  db.run(
    `INSERT INTO applications (
      id, applicant_name, email, loan_amount, stated_monthly_income,
      employment_status, documented_monthly_income, bank_ending_balance,
      bank_has_overdrafts, bank_has_consistent_deposits,
      monthly_withdrawals, monthly_deposits, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted')`,
    [
      id,
      input.applicant_name.trim(),
      normalizedEmail,
      input.loan_amount,
      input.stated_monthly_income,
      input.employment_status,
      input.documented_monthly_income ?? null,
      input.bank_ending_balance ?? null,
      bankHasOverdrafts,
      bankHasConsistentDeposits,
      input.monthly_withdrawals ?? null,
      input.monthly_deposits ?? null,
    ]
  );

  // Audit: application submitted
  const auditId = uuidv4();
  db.run(
    `INSERT INTO audit_log (id, application_id, event_type, from_status, to_status, details)
     VALUES (?, ?, 'application_submitted', NULL, 'submitted', ?)`,
    [auditId, id, JSON.stringify({ applicant_name: input.applicant_name, email: normalizedEmail })]
  );

  saveDb();

  // Now process: submitted → processing → decision
  await transition({
    applicationId: id,
    targetState: 'processing',
    eventType: 'processing_started',
  });

  // Score the application
  const scoreResult = calculateScore({
    stated_monthly_income: input.stated_monthly_income,
    documented_monthly_income: input.documented_monthly_income ?? null,
    loan_amount: input.loan_amount,
    employment_status: input.employment_status,
    bank_ending_balance: input.bank_ending_balance ?? null,
    bank_has_overdrafts: bankHasOverdrafts,
    bank_has_consistent_deposits: bankHasConsistentDeposits,
    monthly_withdrawals: input.monthly_withdrawals ?? null,
    monthly_deposits: input.monthly_deposits ?? null,
  });

  // Update score on the application
  db.run(
    `UPDATE applications SET score = ?, score_breakdown = ?, updated_at = datetime('now') WHERE id = ?`,
    [scoreResult.totalScore, JSON.stringify(scoreResult), id]
  );
  saveDb();

  // Transition to the scoring decision
  await transition({
    applicationId: id,
    targetState: scoreResult.decision,
    eventType: 'scoring_completed',
    details: {
      score: scoreResult.totalScore,
      decision: scoreResult.decision,
    },
    ...(scoreResult.decision === 'flagged_for_review' ? { flaggedReason: 'score_review' } : {}),
  });

  // If auto-approved, queue for disbursement
  if (scoreResult.decision === 'approved') {
    await transition({
      applicationId: id,
      targetState: 'disbursement_queued',
      eventType: 'disbursement_queued',
      details: { loan_amount: input.loan_amount },
    });
  }

  return getApplication(id);
}

export async function getApplication(id: string) {
  const db = await getDb();
  const result = db.exec(
    `SELECT * FROM applications WHERE id = ?`,
    [id]
  );

  if (result.length === 0 || result[0].values.length === 0) {
    throw new NotFoundError('Application', id);
  }

  const columns = result[0].columns;
  const values = result[0].values[0];
  const app: Record<string, unknown> = {};
  columns.forEach((col, i) => {
    app[col] = values[i];
  });

  // Parse score_breakdown from JSON
  if (typeof app.score_breakdown === 'string') {
    app.score_breakdown = JSON.parse(app.score_breakdown);
  }

  return app;
}

export async function listApplications(filters?: { status?: string }) {
  const db = await getDb();
  let query = 'SELECT * FROM applications';
  const params: string[] = [];

  if (filters?.status) {
    query += ' WHERE status = ?';
    params.push(filters.status);
  }

  query += ' ORDER BY created_at DESC';

  const result = db.exec(query, params);
  if (result.length === 0) return [];

  const columns = result[0].columns;
  return result[0].values.map((values) => {
    const app: Record<string, unknown> = {};
    columns.forEach((col, i) => {
      app[col] = values[i];
    });
    if (typeof app.score_breakdown === 'string') {
      app.score_breakdown = JSON.parse(app.score_breakdown);
    }
    return app;
  });
}

export async function reviewApplication(
  id: string,
  decision: 'approved' | 'denied' | 'partially_approved',
  reviewedBy: string,
  note?: string,
  approvedLoanAmount?: number
) {
  const db = await getDb();

  // Verify application exists
  const result = db.exec(`SELECT status, loan_amount FROM applications WHERE id = ?`, [id]);
  if (result.length === 0 || result[0].values.length === 0) {
    throw new NotFoundError('Application', id);
  }

  const currentStatus = result[0].values[0][0] as string;
  const originalLoanAmount = result[0].values[0][1] as number;

  if (currentStatus !== 'flagged_for_review') {
    throw new ValidationError({
      status: `Application must be in 'flagged_for_review' status to review, currently '${currentStatus}'`,
    });
  }

  if (decision === 'partially_approved' && (approvedLoanAmount === undefined || approvedLoanAmount === null)) {
    throw new ValidationError({
      approved_loan_amount: 'is required for partial approval',
    });
  }

  // Update review fields
  const updates: string[] = ['review_note = ?', 'reviewed_by = ?', 'updated_at = datetime(\'now\')'];
  const updateParams: (string | number | null)[] = [note || null, reviewedBy];

  if (decision === 'partially_approved' && approvedLoanAmount !== undefined) {
    updates.push('approved_loan_amount = ?');
    updateParams.push(approvedLoanAmount);
  }

  updateParams.push(id);
  db.run(
    `UPDATE applications SET ${updates.join(', ')} WHERE id = ?`,
    updateParams
  );
  saveDb();

  // Transition to the decision
  await transition({
    applicationId: id,
    targetState: decision,
    eventType: 'admin_review',
    details: {
      decision,
      reviewed_by: reviewedBy,
      note: note || null,
      approved_loan_amount: approvedLoanAmount || null,
    },
  });

  // If approved or partially approved, queue for disbursement
  if (decision === 'approved' || decision === 'partially_approved') {
    const disbursementAmount = decision === 'partially_approved' ? approvedLoanAmount! : originalLoanAmount;
    await transition({
      applicationId: id,
      targetState: 'disbursement_queued',
      eventType: 'disbursement_queued',
      details: { loan_amount: disbursementAmount },
    });
  }

  return getApplication(id);
}

export async function getAuditLog(applicationId: string) {
  const db = await getDb();
  const result = db.exec(
    `SELECT * FROM audit_log WHERE application_id = ? ORDER BY rowid DESC`,
    [applicationId]
  );

  if (result.length === 0) return [];

  return parseAuditRows(result[0].columns, result[0].values);
}

export async function getGlobalAuditLog() {
  const db = await getDb();
  const result = db.exec(
    `SELECT * FROM audit_log ORDER BY rowid DESC LIMIT 200`
  );

  if (result.length === 0) return [];

  return parseAuditRows(result[0].columns, result[0].values);
}

export async function reprocessApplication(id: string) {
  const app = await getApplication(id);

  // Attempt to transition back to processing — the state machine will
  // reject this for terminal states like 'denied' or 'disbursed'
  await transition({
    applicationId: id,
    targetState: 'processing',
    eventType: 'admin_reprocess_attempt',
    details: { from_status: app.status },
  });

  return getApplication(id);
}

function parseAuditRows(columns: string[], rows: unknown[][]) {
  return rows.map((values) => {
    const entry: Record<string, unknown> = {};
    columns.forEach((col, i) => {
      entry[col] = values[i];
    });
    if (typeof entry.details === 'string') {
      entry.details = JSON.parse(entry.details);
    }
    return entry;
  });
}
