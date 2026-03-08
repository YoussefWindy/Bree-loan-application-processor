import { SubmitApplicationInput } from '../src/services/application.service';

// Test scenarios from the PDF specification
export const scenarios: Record<string, {
  input: SubmitApplicationInput;
  expectedDecision: 'approved' | 'denied' | 'flagged_for_review';
  expectedScoreRange: [number, number]; // [min, max]
  description: string;
}> = {
  scenario1_jane_1500: {
    description: 'Jane Doe - Strong application, small loan',
    input: {
      applicant_name: 'Jane Doe',
      email: 'jane@example.com',
      loan_amount: 1500,
      stated_monthly_income: 5000,
      employment_status: 'employed',
      documented_monthly_income: 4800,
      bank_ending_balance: 12000,
      bank_has_overdrafts: false,
      bank_has_consistent_deposits: true,
      monthly_withdrawals: 1200,
      monthly_deposits: 4800,
    },
    expectedDecision: 'approved',
    expectedScoreRange: [97, 98],
  },
  scenario2_bob_2000: {
    description: 'Bob Smith - Weak application, large loan relative to income',
    input: {
      applicant_name: 'Bob Smith',
      email: 'bob@example.com',
      loan_amount: 2000,
      stated_monthly_income: 1400,
      employment_status: 'self-employed',
      documented_monthly_income: 1350,
      bank_ending_balance: 500,
      bank_has_overdrafts: true,
      bank_has_consistent_deposits: false,
      monthly_withdrawals: 1100,
      monthly_deposits: 1350,
    },
    expectedDecision: 'denied',
    expectedScoreRange: [48, 50],
  },
  scenario3_bob_300: {
    description: 'Bob Smith - Same profile, much smaller loan',
    input: {
      applicant_name: 'Bob Smith',
      email: 'bob2@example.com', // Different email to avoid duplicate
      loan_amount: 300,
      stated_monthly_income: 1400,
      employment_status: 'self-employed',
      documented_monthly_income: 1350,
      bank_ending_balance: 500,
      bank_has_overdrafts: true,
      bank_has_consistent_deposits: false,
      monthly_withdrawals: 1100,
      monthly_deposits: 1350,
    },
    expectedDecision: 'flagged_for_review',
    expectedScoreRange: [73, 74],
  },
  scenario4_jane_4500: {
    description: 'Jane Doe - Strong profile, large loan relative to income',
    input: {
      applicant_name: 'Jane Doe',
      email: 'jane2@example.com',
      loan_amount: 4500,
      stated_monthly_income: 5000,
      employment_status: 'employed',
      documented_monthly_income: 4800,
      bank_ending_balance: 12000,
      bank_has_overdrafts: false,
      bank_has_consistent_deposits: true,
      monthly_withdrawals: 1200,
      monthly_deposits: 4800,
    },
    expectedDecision: 'flagged_for_review',
    expectedScoreRange: [72, 73],
  },
  scenario5_carol_1000: {
    description: 'Carol Tester - All null financial docs',
    input: {
      applicant_name: 'Carol Tester',
      email: 'carol@example.com',
      loan_amount: 1000,
      stated_monthly_income: 8000,
      employment_status: 'employed',
      documented_monthly_income: null,
      bank_ending_balance: null,
      bank_has_overdrafts: null,
      bank_has_consistent_deposits: null,
      monthly_withdrawals: null,
      monthly_deposits: null,
    },
    expectedDecision: 'flagged_for_review',
    expectedScoreRange: [69, 70],
  },
  scenario6_dave_2000: {
    description: 'Dave Fraud - Massive income overstatement',
    input: {
      applicant_name: 'Dave Fraud',
      email: 'dave@example.com',
      loan_amount: 2000,
      stated_monthly_income: 10000,
      employment_status: 'employed',
      documented_monthly_income: 1400,
      bank_ending_balance: 500,
      bank_has_overdrafts: true,
      bank_has_consistent_deposits: false,
      monthly_withdrawals: 1100,
      monthly_deposits: 1400,
    },
    expectedDecision: 'denied',
    expectedScoreRange: [49, 50],
  },
};
