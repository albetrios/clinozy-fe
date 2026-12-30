import type { PaymentIntent, SetupIntent } from '@stripe/stripe-js';

/**
 * Where a payment stands once nobody can pay it (again): the money is in, the bank is still
 * working on it, or the bill was closed (its plan was changed or dropped).
 */
export type PaymentOutcome = 'received' | 'processing' | 'gone';

/** The outcome a PaymentIntent's status means, or `null` while it can still be paid. */
export function paymentOutcomeOf(
  intent: Pick<PaymentIntent, 'status'> | null | undefined,
): PaymentOutcome | null {
  switch (intent?.status) {
    case 'succeeded':
      return 'received';
    case 'processing':
      return 'processing';
    case 'canceled':
      return 'gone';
    default:
      return null;
  }
}

/** The id of the card a finished SetupIntent saved, or `null` when it saved none (yet). */
export function savedCardIdOf(
  intent: Pick<SetupIntent, 'status' | 'payment_method'> | null | undefined,
): string | null {
  if (intent?.status !== 'succeeded') return null;
  const card = intent.payment_method;
  return typeof card === 'string' ? card : (card?.id ?? null);
}
