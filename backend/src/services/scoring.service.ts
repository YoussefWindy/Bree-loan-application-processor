import { config } from '../config';

export interface ApplicationData {
  stated_monthly_income: number;
  documented_monthly_income: number | null;
  loan_amount: number;
  employment_status: string;
  bank_ending_balance: number | null;
  bank_has_overdrafts: number | null;  // 0/1/null (SQLite boolean)
  bank_has_consistent_deposits: number | null;
  monthly_withdrawals: number | null;
  monthly_deposits: number | null;
}

export interface ScoreBreakdown {
  incomeVerification: { raw: number; weighted: number };
  incomeLevel: { raw: number; weighted: number };
  accountStability: { points: number };
  employmentStatus: { points: number };
  debtToIncome: { raw: number; weighted: number };
  totalScore: number;
  decision: 'approved' | 'denied' | 'flagged_for_review';
}

function scoreIncomeVerification(stated: number, documented: number | null): number {
  if (documented === null || documented === undefined) return config.scoring.nullScore;

  const { toleranceAbove, toleranceBelow } = config.scoring.incomeVerification;

  if (documented > stated) {
    // Documented exceeds stated (applicant under-reported)
    const deviation = (documented - stated) / stated;
    return deviation <= toleranceAbove ? 100 : 0;
  } else {
    // Documented is at or below stated (applicant may have overstated)
    if (stated === 0) return 0;
    const deviation = (stated - documented) / stated;
    return deviation <= toleranceBelow ? 100 : 0;
  }
}

function scoreIncomeLevel(statedMonthlyIncome: number, loanAmount: number): number {
  const ratio = statedMonthlyIncome / loanAmount;
  return ratio >= config.scoring.incomeLevel.minimumRatio ? 100 : 0;
}

function scoreAccountStability(
  endingBalance: number | null,
  hasOverdrafts: number | null,
  hasConsistentDeposits: number | null
): number {
  const { endingBalancePoints, noOverdraftsPoints, consistentDepositsPoints } =
    config.scoring.accountStability;

  // If all bank fields are null, return null score
  if (endingBalance === null && hasOverdrafts === null && hasConsistentDeposits === null) {
    return (config.scoring.nullScore / 100) * (endingBalancePoints + noOverdraftsPoints + consistentDepositsPoints);
  }

  let points = 0;
  if (endingBalance !== null && endingBalance > 0) points += endingBalancePoints;
  if (hasOverdrafts !== null && hasOverdrafts === 0) points += noOverdraftsPoints;
  if (hasConsistentDeposits !== null && hasConsistentDeposits === 1) points += consistentDepositsPoints;

  return points;
}

function scoreEmploymentStatus(status: string | null): number {
  if (status === null || status === undefined) {
    return (config.scoring.nullScore / 100) * config.scoring.employmentStatus.employed;
  }

  const normalized = status.toLowerCase().replace(/[_-]/g, '');
  switch (normalized) {
    case 'employed': return config.scoring.employmentStatus.employed;
    case 'selfemployed': return config.scoring.employmentStatus.selfEmployed;
    case 'unemployed': return config.scoring.employmentStatus.unemployed;
    default: return 0;
  }
}

function scoreDebtToIncome(withdrawals: number | null, deposits: number | null): number {
  if (withdrawals === null || deposits === null || deposits === 0) {
    return config.scoring.nullScore;
  }

  const ratio = withdrawals / deposits;
  return Math.min(Math.max(1 - ratio, 0), 1) * 100;
}

export function calculateScore(data: ApplicationData): ScoreBreakdown {
  const { weights } = config.scoring;

  const f1Raw = scoreIncomeVerification(data.stated_monthly_income, data.documented_monthly_income);
  const f1Weighted = f1Raw * weights.incomeVerification;

  const f2Raw = scoreIncomeLevel(data.stated_monthly_income, data.loan_amount);
  const f2Weighted = f2Raw * weights.incomeLevel;

  // F3 and F4 return direct points (already within their weight)
  const f3Points = scoreAccountStability(
    data.bank_ending_balance,
    data.bank_has_overdrafts,
    data.bank_has_consistent_deposits
  );

  const f4Points = scoreEmploymentStatus(data.employment_status);

  const f5Raw = scoreDebtToIncome(data.monthly_withdrawals, data.monthly_deposits);
  const f5Weighted = f5Raw * weights.debtToIncome;

  const totalScore = Math.max(0, f1Weighted + f2Weighted + f3Points + f4Points + f5Weighted);

  const { autoApprove, flagForReview } = config.scoring.thresholds;
  let decision: ScoreBreakdown['decision'];
  if (totalScore >= autoApprove) {
    decision = 'approved';
  } else if (totalScore >= flagForReview) {
    decision = 'flagged_for_review';
  } else {
    decision = 'denied';
  }

  return {
    incomeVerification: { raw: f1Raw, weighted: f1Weighted },
    incomeLevel: { raw: f2Raw, weighted: f2Weighted },
    accountStability: { points: f3Points },
    employmentStatus: { points: f4Points },
    debtToIncome: { raw: f5Raw, weighted: f5Weighted },
    totalScore,
    decision,
  };
}
