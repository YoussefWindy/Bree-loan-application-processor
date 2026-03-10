import { validateTransition } from '../src/services/state-machine.service';
import { InvalidStateTransitionError } from '../src/errors';

describe('State Machine', () => {
  describe('Valid Transitions', () => {
    const validTransitions: [string, string][] = [
      ['submitted', 'processing'],
      ['processing', 'approved'],
      ['processing', 'denied'],
      ['processing', 'flagged_for_review'],
      ['flagged_for_review', 'approved'],
      ['flagged_for_review', 'denied'],
      // ['flagged_for_review', 'partially_approved'],
      ['approved', 'disbursement_queued'],
      // ['partially_approved', 'disbursement_queued'],
      ['disbursement_queued', 'disbursed'],
      ['disbursement_queued', 'disbursement_failed'],
      ['disbursement_queued', 'flagged_for_review'],
      ['disbursement_failed', 'disbursement_queued'],
      ['disbursement_failed', 'flagged_for_review'],
    ];

    validTransitions.forEach(([from, to]) => {
      it(`allows ${from} → ${to}`, () => {
        expect(() => validateTransition(from, to)).not.toThrow();
      });
    });
  });

  describe('Invalid Transitions', () => {
    const invalidTransitions: [string, string][] = [
      ['denied', 'processing'],
      ['denied', 'approved'],
      ['disbursed', 'denied'],
      ['disbursed', 'disbursement_queued'],
      ['submitted', 'approved'],
      ['submitted', 'denied'],
      ['processing', 'disbursement_queued'],
      ['approved', 'denied'],
      ['flagged_for_review', 'disbursement_queued'],
    ];

    invalidTransitions.forEach(([from, to]) => {
      it(`rejects ${from} → ${to}`, () => {
        expect(() => validateTransition(from, to)).toThrow(InvalidStateTransitionError);
      });
    });
  });

  describe('Error details', () => {
    it('includes current and target state in error', () => {
      try {
        validateTransition('denied', 'approved');
        fail('Expected error');
      } catch (err) {
        expect(err).toBeInstanceOf(InvalidStateTransitionError);
        const error = err as InvalidStateTransitionError;
        expect(error.currentState).toBe('denied');
        expect(error.targetState).toBe('approved');
        expect(error.statusCode).toBe(409);
        expect(error.code).toBe('INVALID_STATE_TRANSITION');
      }
    });
  });
});
