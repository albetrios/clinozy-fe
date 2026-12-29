import {
  Elements,
  PaymentElement,
  useElements,
  useStripe,
} from '@stripe/react-stripe-js';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { PaymentOutcome } from '@/lib/billing/stripe-intent.ts';
import { getStripePromise } from '@/shared/billing/load-stripe.ts';
import {
  SETTINGS_KEYS,
  SETTINGS_NS,
} from '@/shared/components/SettingsModal/settings.constants.ts';
import { Button } from '@/shared/components/ui/button.tsx';

import { confirmCardSetup, confirmPaymentIntent } from './confirm-intent.ts';

type StripeBillingIntent = 'payment' | 'setup';

interface StripePaymentFormBase {
  clientSecret: string;
  onCancel: () => void;
  /** The cancel is on its way: both buttons wait for it. */
  isCancelling?: boolean;
}

/** Pay a bill, or save a card — each says what came of it. */
export type StripePaymentFormProps = StripePaymentFormBase &
  (
    | {
        intent?: 'payment';
        /** Nobody can pay this bill (again): the money is in, on its way, or the bill is closed. */
        onComplete: (outcome: PaymentOutcome) => void;
        /** Why the last try was refused, when the page opens on one (back from the bank). */
        refusal?: string | null;
      }
    | {
        intent: 'setup';
        /** The card is saved; its id at Stripe. */
        onComplete: (cardId: string) => void;
        refusal?: undefined;
      }
  );

const FORM_KEYS = SETTINGS_KEYS.panels.billing.paymentForm;

/** The submit button's key: save a card (setup) or confirm a payment, and its busy form. */
function submitLabelKey(intent: StripeBillingIntent, isSubmitting: boolean): string {
  if (intent === 'setup') {
    return isSubmitting ? FORM_KEYS.savingMethod : FORM_KEYS.saveMethod;
  }
  return isSubmitting ? FORM_KEYS.confirmingPayment : FORM_KEYS.confirmPayment;
}

function StripePaymentFormInner(props: StripePaymentFormProps) {
  const { clientSecret, onCancel, isCancelling = false } = props;
  const intent = props.intent ?? 'payment';
  const { t } = useTranslation(SETTINGS_NS);
  const stripe = useStripe();
  const elements = useElements();
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Synchronous twin of `isSubmitting`: a double click lands before the button is disabled.
  const isSubmittingRef = useRef(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(props.refusal ?? null);

  async function handleSubmit() {
    if (!(stripe && elements) || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setErrorMessage(null);

    const input = { stripe, elements, clientSecret };
    let refusal: string | null | undefined;
    if (props.intent === 'setup') {
      const answer = await confirmCardSetup(input);
      if ('settled' in answer) props.onComplete(answer.settled);
      else refusal = answer.refusal ?? t(FORM_KEYS.cardNotSaved);
    } else {
      const answer = await confirmPaymentIntent(input);
      if ('settled' in answer) props.onComplete(answer.settled);
      else refusal = answer.refusal ?? t(FORM_KEYS.paymentNotCompleted);
    }

    isSubmittingRef.current = false;
    setIsSubmitting(false);
    if (refusal) setErrorMessage(refusal);
  }

  return (
    <div className="flex flex-col gap-3" data-testid="stripe-payment-form">
      <PaymentElement />
      {errorMessage ? (
        <p
          className="text-destructive text-xs"
          data-testid="stripe-payment-error"
          role="alert"
        >
          {errorMessage}
        </p>
      ) : null}
      {/* A drawer footer's order (`_patterns.md:35`): close, then the primary. */}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          isLoading={isCancelling}
          disabled={isSubmitting || isCancelling}
          data-testid="stripe-payment-cancel"
        >
          {t(FORM_KEYS.cancel)}
        </Button>
        <Button
          type="button"
          onClick={() => void handleSubmit()}
          disabled={!(stripe && elements) || isSubmitting || isCancelling}
          data-testid="stripe-payment-submit"
        >
          {t(submitLabelKey(intent, isSubmitting))}
        </Button>
      </div>
    </div>
  );
}

/**
 * Stripe Payment Element — subscription payment (PaymentIntent) or add card (SetupIntent). Keyed
 * by the secret: Stripe binds a form to the one it was made with, so another bill is another form.
 */
export function StripePaymentForm(props: StripePaymentFormProps) {
  const { clientSecret } = props;
  return (
    <Elements key={clientSecret} stripe={getStripePromise()} options={{ clientSecret }}>
      <StripePaymentFormInner {...props} />
    </Elements>
  );
}
