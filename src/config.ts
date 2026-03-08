import dotenv from 'dotenv';
dotenv.config();

export const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  dbPath: process.env.DB_PATH || './loan_processor.db',

  admin: {
    username: process.env.ADMIN_USERNAME || 'admin',
    password: process.env.ADMIN_PASSWORD || 'password',
  },

  scoring: {
    weights: {
      incomeVerification: 0.30,
      incomeLevel: 0.25,
      accountStability: 0.20,
      employmentStatus: 0.15,
      debtToIncome: 0.10,
    },
    thresholds: {
      autoApprove: 75,
      flagForReview: 50,
    },
    incomeVerification: {
      toleranceAbove: 0.10,   // documented can exceed stated by up to 10%
      toleranceBelow: 0.05,   // documented can fall below stated by up to 5%
    },
    incomeLevel: {
      minimumRatio: 3.0,
    },
    accountStability: {
      endingBalancePoints: 7,
      noOverdraftsPoints: 7,
      consistentDepositsPoints: 6,
    },
    employmentStatus: {
      employed: 15,
      selfEmployed: 10,
      unemployed: 0,
    },
    nullScore: 49,
  },

  stateTransitions: {
    submitted: ['processing'],
    processing: ['approved', 'denied', 'flagged_for_review'],
    flagged_for_review: ['approved', 'denied'/*, 'partially_approved'*/],
    approved: ['disbursement_queued'],
    //partially_approved: ['disbursement_queued'],
    disbursement_queued: ['disbursed', 'disbursement_failed', 'flagged_for_review'],
    disbursement_failed: ['disbursement_queued', 'flagged_for_review'],
    denied: [] as string[],
    disbursed: [] as string[],
  } as Record<string, string[]>,

  disbursement: {
    maxRetryAttempts: parseInt(process.env.MAX_RETRY_ATTEMPTS || '3', 10),
    timeoutMs: parseInt(process.env.DISBURSEMENT_TIMEOUT_MS || '1800000', 10),
    timeoutCheckIntervalMs: parseInt(process.env.TIMEOUT_CHECK_INTERVAL_MS || '30000', 10),
  },

  duplicatePrevention: {
    windowMs: parseInt(process.env.DUPLICATE_WINDOW_MS || '300000', 10),
  },
};
