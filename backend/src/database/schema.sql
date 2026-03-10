CREATE TABLE IF NOT EXISTS applications (
  id TEXT PRIMARY KEY,
  applicant_name TEXT NOT NULL,
  email TEXT NOT NULL,
  loan_amount REAL NOT NULL,
  stated_monthly_income REAL NOT NULL,
  employment_status TEXT NOT NULL,
  documented_monthly_income REAL,
  bank_ending_balance REAL,
  bank_has_overdrafts INTEGER,
  bank_has_consistent_deposits INTEGER,
  monthly_withdrawals REAL,
  monthly_deposits REAL,
  status TEXT NOT NULL DEFAULT 'submitted',
  score REAL,
  score_breakdown TEXT,
  approved_loan_amount REAL,
  review_note TEXT,
  reviewed_by TEXT,
  flagged_reason TEXT,
  retry_count INTEGER DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  details TEXT,
  retry_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS webhook_events (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL,
  transaction_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  processed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_app_email_amount ON applications(email, loan_amount, created_at);
CREATE INDEX IF NOT EXISTS idx_app_status ON applications(status);
CREATE INDEX IF NOT EXISTS idx_audit_app ON audit_log(application_id);
CREATE INDEX IF NOT EXISTS idx_webhook_txn ON webhook_events(transaction_id);
