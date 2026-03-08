import { calculateScore, ApplicationData } from '../src/services/scoring.service';
import { scenarios } from './test-data';

function toScoringData(input: any): ApplicationData {
  return {
    stated_monthly_income: input.stated_monthly_income,
    documented_monthly_income: input.documented_monthly_income ?? null,
    loan_amount: input.loan_amount,
    employment_status: input.employment_status,
    bank_ending_balance: input.bank_ending_balance ?? null,
    bank_has_overdrafts: input.bank_has_overdrafts === null || input.bank_has_overdrafts === undefined
      ? null
      : input.bank_has_overdrafts ? 1 : 0,
    bank_has_consistent_deposits: input.bank_has_consistent_deposits === null || input.bank_has_consistent_deposits === undefined
      ? null
      : input.bank_has_consistent_deposits ? 1 : 0,
    monthly_withdrawals: input.monthly_withdrawals ?? null,
    monthly_deposits: input.monthly_deposits ?? null,
  };
}

describe('Scoring Engine', () => {
  describe('Test Scenarios from PDF', () => {
    Object.entries(scenarios).forEach(([name, scenario]) => {
      it(`${name}: ${scenario.description}`, () => {
        const data = toScoringData(scenario.input);
        const result = calculateScore(data);

        expect(result.decision).toBe(scenario.expectedDecision);
        expect(result.totalScore).toBeGreaterThanOrEqual(scenario.expectedScoreRange[0]);
        expect(result.totalScore).toBeLessThanOrEqual(scenario.expectedScoreRange[1]);
      });
    });
  });

  describe('Specific Score Values', () => {
    it('Scenario 1 (Jane $1500) scores exactly 97.5', () => {
      const data = toScoringData(scenarios.scenario1_jane_1500.input);
      const result = calculateScore(data);
      expect(result.totalScore).toBeCloseTo(97.5, 1);
    });

    it('Scenario 2 (Bob $2000) scores exactly 48.85', () => {
      const data = toScoringData(scenarios.scenario2_bob_2000.input);
      const result = calculateScore(data);
      expect(result.totalScore).toBeCloseTo(48.85, 1);
    });

    it('Scenario 5 (Carol $1000) scores exactly 69.4', () => {
      const data = toScoringData(scenarios.scenario5_carol_1000.input);
      const result = calculateScore(data);
      expect(result.totalScore).toBeCloseTo(69.4, 1);
    });

    it('Scenario 6 (Dave $2000) scores exactly 49.14', () => {
      const data = toScoringData(scenarios.scenario6_dave_2000.input);
      const result = calculateScore(data);
      expect(result.totalScore).toBeCloseTo(49.14, 1);
    });
  });

  describe('Score Breakdown', () => {
    it('returns correct breakdown for Scenario 1', () => {
      const data = toScoringData(scenarios.scenario1_jane_1500.input);
      const result = calculateScore(data);

      expect(result.incomeVerification.raw).toBe(100);
      expect(result.incomeVerification.weighted).toBeCloseTo(30, 1);
      expect(result.incomeLevel.raw).toBe(100);
      expect(result.incomeLevel.weighted).toBeCloseTo(25, 1);
      expect(result.accountStability.points).toBe(20);
      expect(result.employmentStatus.points).toBe(15);
      expect(result.debtToIncome.raw).toBeCloseTo(75, 0);
      expect(result.debtToIncome.weighted).toBeCloseTo(7.5, 1);
    });
  });

  describe('Edge Cases', () => {
    it('handles all-null financial data', () => {
      const data: ApplicationData = {
        stated_monthly_income: 5000,
        documented_monthly_income: null,
        loan_amount: 1000,
        employment_status: 'employed',
        bank_ending_balance: null,
        bank_has_overdrafts: null,
        bank_has_consistent_deposits: null,
        monthly_withdrawals: null,
        monthly_deposits: null,
      };
      const result = calculateScore(data);
      expect(result.totalScore).toBeGreaterThan(0);
      expect(result.incomeVerification.raw).toBe(49);
    });

    it('income verification: documented exactly equals stated', () => {
      const data: ApplicationData = {
        stated_monthly_income: 5000,
        documented_monthly_income: 5000,
        loan_amount: 1000,
        employment_status: 'employed',
        bank_ending_balance: 1000,
        bank_has_overdrafts: 0,
        bank_has_consistent_deposits: 1,
        monthly_withdrawals: 1000,
        monthly_deposits: 5000,
      };
      const result = calculateScore(data);
      expect(result.incomeVerification.raw).toBe(100);
    });

    it('income verification: >50% overstatement caps at 0 (no negative)', () => {
      const data: ApplicationData = {
        stated_monthly_income: 10000,
        documented_monthly_income: 1000,
        loan_amount: 1000,
        employment_status: 'employed',
        bank_ending_balance: 1000,
        bank_has_overdrafts: 0,
        bank_has_consistent_deposits: 1,
        monthly_withdrawals: 500,
        monthly_deposits: 1000,
      };
      const result = calculateScore(data);
      expect(result.incomeVerification.raw).toBe(0);
      expect(result.totalScore).toBeGreaterThanOrEqual(0);
    });
  });
});
