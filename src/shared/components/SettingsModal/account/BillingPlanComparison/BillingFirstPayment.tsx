import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import { cn } from '@/lib/utils.ts';
import { TONE_CLASSES } from '@/shared/app/app-tones.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import type { FirstPayment } from '@/shared/hooks/useSubscription/index.ts';
import { Check, Clock, TriangleAlert } from '@/shared/icons/index.ts';

import { BILLING_PLAN_KEYS, BILLING_PLAN_NS } from './billing-plan.constants.ts';

const NOTICE_KEYS = BILLING_PLAN_KEYS.notice;
const PAYMENT_KEYS = BILLING_PLAN_KEYS.payment;

/** After this long the message says that it can take a few minutes. */
const TAKES_LONG_AFTER_MS = 15_000;

/** "Payment received" (or being processed), and the plan that turns on by itself. */
function PaymentUnderWay({
  state,
  planName,
}: {
  state: 'received' | 'processing';
  planName: string;
}) {
  const { t } = useTranslation(BILLING_PLAN_NS);
  const [takesLong, setTakesLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setTakesLong(true), TAKES_LONG_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  const received = state === 'received';
  const Icon = received ? Check : Clock;
  return (
    <div
      className={cn(
        TONE_CLASSES[received ? 'sage' : 'butter'].surface,
        'flex items-start gap-3 rounded-xl border px-4 py-3',
      )}
      data-testid="billing-payment-status"
      data-state={state}
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <output className="text-detail block min-w-0 flex-1 text-pretty">
        <span className="block font-semibold">
          {t(received ? PAYMENT_KEYS.received : PAYMENT_KEYS.processing)}
        </span>
        <span className="block">
          {t(received ? PAYMENT_KEYS.receivedBody : PAYMENT_KEYS.processingBody, {
            name: planName,
          })}
        </span>
        {takesLong ? (
          <span className="block" data-testid="billing-payment-slow">
            {t(PAYMENT_KEYS.slow)}
          </span>
        ) : null}
      </output>
    </div>
  );
}

/** Props of {@link BillingFirstPayment}. */
export interface BillingFirstPaymentProps {
  state: FirstPayment['state'];
  planName: string;
  /** "Try again", when the payment step could not be opened. */
  onRetry: () => void;
  /** Drops the plan, for a reader who may; the payment form carries its own Cancel. */
  onDrop?: () => void;
  dropping?: boolean;
}

/**
 * How the first payment of a chosen plan stands, in the notice's place: being checked, still to be
 * paid, received or processed (the plan then turns on by itself), or why it cannot be paid here —
 * and then the plan can be dropped from this line, as there is no form to cancel.
 */
export function BillingFirstPayment({
  state,
  planName,
  onRetry,
  onDrop,
  dropping = false,
}: BillingFirstPaymentProps) {
  const { t } = useTranslation(BILLING_PLAN_NS);
  const { t: tErrors } = useTranslation(ERRORS_NS);
  if (state === 'received' || state === 'processing') {
    return <PaymentUnderWay state={state} planName={planName} />;
  }
  const checking = state === 'checking';
  const line = {
    checking: NOTICE_KEYS.checking,
    unavailable: NOTICE_KEYS.unavailable,
    gone: NOTICE_KEYS.gone,
    form: NOTICE_KEYS.incomplete,
    none: NOTICE_KEYS.incomplete,
  }[state];
  const canDrop = onDrop && !checking && state !== 'form';
  const Icon = checking ? Clock : TriangleAlert;
  const Line = checking ? 'output' : 'p';
  return (
    <div
      className={cn(
        'flex min-h-12 flex-wrap items-center gap-3 rounded-xl border px-4 py-2.5',
        checking ? 'bg-muted/30' : TONE_CLASSES.butter.surface,
      )}
      data-testid="billing-notice"
      data-kind="incomplete"
      data-state={state}
    >
      <Icon aria-hidden className="size-4 shrink-0 opacity-70" />
      <Line className="text-detail min-w-40 flex-1 text-pretty">{t(line)}</Line>
      {state === 'unavailable' ? (
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          onClick={onRetry}
          data-testid="billing-payment-retry"
        >
          {tErrors(ERRORS_KEYS.frontend.query.retry)}
        </Button>
      ) : null}
      {canDrop ? (
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          isLoading={dropping}
          onClick={onDrop}
          data-testid="billing-drop-plan"
        >
          {t(NOTICE_KEYS.drop)}
        </Button>
      ) : null}
    </div>
  );
}
