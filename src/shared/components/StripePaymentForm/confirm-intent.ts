import type { Stripe, StripeElements, StripeError } from '@stripe/stripe-js';

import {
  type PaymentOutcome,
  paymentOutcomeOf,
  savedCardIdOf,
} from '@/lib/billing/stripe-intent.ts';
import { stripeBillingReturnUrl } from '@/lib/billing/stripe-return.ts';

/** What Stripe answered: it is settled, or why the form stays (`null`: Stripe gave no reason). */
export type ConfirmAnswer<T> = { settled: T } | { refusal: string | null };

interface ConfirmInput {
  stripe: Stripe;
  elements: StripeElements;
  clientSecret: string;
}

/** Stripe's plain no: a refused card or a field to correct. Nothing was charged. */
function isPlainRefusal(error: StripeError | undefined): boolean {
  return error?.type === 'card_error' || error?.type === 'validation_error';
}

/** A Stripe.js call that throws or never reaches Stripe answers like one with no result. */
async function answerOf<T>(call: Promise<T>): Promise<T | null> {
  try {
    return await call;
  } catch {
    return null;
  }
}

function confirmOptions(elements: StripeElements) {
  return {
    elements,
    redirect: 'if_required' as const,
    confirmParams: { return_url: stripeBillingReturnUrl() },
  };
}

/**
 * Confirms the payment. An error is not yet a no: somebody else may have paid this same bill (a
 * second tab, a form left open), or the answer got lost on the way. So unless Stripe plainly
 * refused, the payment itself is read before the form says that it failed.
 */
export async function confirmPaymentIntent({
  stripe,
  elements,
  clientSecret,
}: ConfirmInput): Promise<ConfirmAnswer<PaymentOutcome>> {
  const result = await answerOf(stripe.confirmPayment(confirmOptions(elements)));
  const error = result?.error;
  let outcome = paymentOutcomeOf(result?.paymentIntent ?? error?.payment_intent);
  if (!(outcome || isPlainRefusal(error))) {
    const read = await answerOf(stripe.retrievePaymentIntent(clientSecret));
    outcome = paymentOutcomeOf(read?.paymentIntent);
  }
  return outcome ? { settled: outcome } : { refusal: error?.message ?? null };
}

/** Saves the card; settled with its id. Read again as {@link confirmPaymentIntent} does. */
export async function confirmCardSetup({
  stripe,
  elements,
  clientSecret,
}: ConfirmInput): Promise<ConfirmAnswer<string>> {
  const result = await answerOf(stripe.confirmSetup(confirmOptions(elements)));
  const error = result?.error;
  let cardId = savedCardIdOf(result?.setupIntent ?? error?.setup_intent);
  if (!(cardId || isPlainRefusal(error))) {
    const read = await answerOf(stripe.retrieveSetupIntent(clientSecret));
    cardId = savedCardIdOf(read?.setupIntent);
  }
  return cardId ? { settled: cardId } : { refusal: error?.message ?? null };
}
