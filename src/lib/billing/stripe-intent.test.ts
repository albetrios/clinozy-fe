import { describe, expect, it } from 'vitest';

import { paymentOutcomeOf, savedCardIdOf } from './stripe-intent.ts';

describe('paymentOutcomeOf', () => {
  it.each([
    ['succeeded', 'received'],
    ['processing', 'processing'],
    ['canceled', 'gone'],
    ['requires_payment_method', null],
    ['requires_confirmation', null],
    ['requires_action', null],
    ['requires_capture', null],
  ] as const)('%s → %s', (status, outcome) => {
    expect(paymentOutcomeOf({ status })).toBe(outcome);
  });

  it('knows nothing of a payment it was not given', () => {
    expect(paymentOutcomeOf(null)).toBeNull();
    expect(paymentOutcomeOf(undefined)).toBeNull();
  });
});

describe('savedCardIdOf', () => {
  it('reads the id, expanded or not, once the card is saved', () => {
    expect(savedCardIdOf({ status: 'succeeded', payment_method: 'pm_1' })).toBe('pm_1');
    expect(
      savedCardIdOf({ status: 'succeeded', payment_method: { id: 'pm_2' } as never }),
    ).toBe('pm_2');
    expect(savedCardIdOf({ status: 'succeeded', payment_method: null })).toBeNull();
  });

  it('is null while it is not', () => {
    expect(
      savedCardIdOf({ status: 'requires_action', payment_method: 'pm_1' }),
    ).toBeNull();
    expect(savedCardIdOf(undefined)).toBeNull();
  });
});
