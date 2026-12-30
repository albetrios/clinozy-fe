import { useTranslation } from 'react-i18next';

import { isolateText } from '@/lib/bidi-isolate.ts';
import { cn } from '@/lib/utils.ts';
import type {
  BillingCardName,
  BillingPaymentRetry,
  BillingSubscription,
} from '@/shared/api/billing-contracts.ts';
import { TONE_CLASSES } from '@/shared/app/app-tones.ts';
import { isSafeExternalHttpsUrl } from '@/shared/auth/redirect-safety.ts';
import { isStripeEnabled } from '@/shared/billing/stripe-config.ts';
import { SETTINGS_NS } from '@/shared/components/SettingsModal/settings.constants.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { apiErrorReason, notifyWriteError } from '@/shared/errors/errorHandler.ts';
import { useLocaleFormat } from '@/shared/hooks/useLocaleFormat/index.ts';
import {
  useRefreshPlan,
  useResumeSubscription,
  useRetryOverduePayment,
} from '@/shared/hooks/useSubscription/index.ts';
import { Calendar, TriangleAlert } from '@/shared/icons/index.ts';
import { notify } from '@/shared/notify/index.ts';

import { BILLING_PLAN_KEYS, BILLING_PLAN_NS } from './billing-plan.constants.ts';
import {
  type SubscriptionNoticeKind,
  subscriptionNoticeKind,
} from './plan-comparison.ts';
import { cardEnding, PLAN_DATE } from './plan-labels.ts';

const NOTICE_KEYS = BILLING_PLAN_KEYS.notice;

/** One toast for the payment: a second try replaces the first answer. */
const PAYMENT_TOAST = 'billing-retry-payment';

/** Opens Stripe's page in a new tab — or here, when the browser blocks one opened after a wait. */
function openPaymentPage(url: string) {
  const opened = window.open(url, '_blank');
  if (opened) opened.opener = null;
  else window.location.assign(url);
}

/** clinozy-be's reason when there is nothing overdue to pay: it was paid, or the plan ended. */
const NOT_PAST_DUE_REASON = 'subscription_not_past_due';

/** Props of {@link BillingSubscriptionNotice}. */
export interface BillingSubscriptionNoticeProps {
  subscription: BillingSubscription | null;
  /** The plan's name, for "Update your payment method to keep <plan>." */
  planName: string;
  /** "Resubscribe" and "Pay now" are a billing manager's acts; a member reads the notice alone. */
  canManage: boolean;
  /** The card "Pay now" and Stripe's own next try charge: the default one, once it is known. */
  payingCard?: BillingCardName | null;
  /** The paying card is being changed: "Pay now" waits, or it would charge the old one. */
  payHeld?: boolean;
}

/**
 * The subscription's state in one line under the plan, the way Claude's billing page states it:
 * "Your plan renews on <day>.", "Your subscription will be canceled on <day>." with "Resubscribe"
 * beside it (the resume route), a trial's end, or an overdue payment with the card that is tried
 * next and "Pay now", which charges it. Nothing on Free; a first payment is
 * {@link BillingFirstPayment}'s to say.
 */
export function BillingSubscriptionNotice({
  subscription,
  planName,
  canManage,
  payingCard = null,
  payHeld = false,
}: BillingSubscriptionNoticeProps) {
  const { t } = useTranslation(BILLING_PLAN_NS);
  const { t: tSettings } = useTranslation(SETTINGS_NS);
  const { formatDate } = useLocaleFormat();
  const refreshPlan = useRefreshPlan();
  const resume = useResumeSubscription();
  const retry = useRetryOverduePayment();
  const kind = subscriptionNoticeKind(subscription);
  if (!(subscription && kind)) return null;

  const reportPayment = ({
    status,
    failureMessage,
    nextActionUrl,
    card,
  }: BillingPaymentRetry) => {
    if (status === 'paid') {
      notify.success(t(NOTICE_KEYS.paid), { id: PAYMENT_TOAST });
    } else if (status === 'failed') {
      const reason = failureMessage ?? t(NOTICE_KEYS.payFailed);
      if (!card) {
        notify.error(reason, { id: PAYMENT_TOAST });
        return;
      }
      notify.error(t(NOTICE_KEYS.payRefused, { card: cardEnding(card, tSettings) }), {
        id: PAYMENT_TOAST,
        description: reason,
      });
    } else {
      // Without a page to confirm on there is nothing to finish: it reads as a failed try.
      const canConfirm = nextActionUrl !== null && isSafeExternalHttpsUrl(nextActionUrl);
      if (!canConfirm) {
        notify.error(t(NOTICE_KEYS.payFailed), { id: PAYMENT_TOAST });
        return;
      }
      notify.info(t(NOTICE_KEYS.payConfirm), { id: PAYMENT_TOAST });
      openPaymentPage(nextActionUrl);
    }
  };

  /** Not tried at all. Nothing overdue any more usually means that somebody else just paid. */
  const reportNotTried = async (error: unknown) => {
    const now = await refreshPlan().catch(() => null);
    const paid = now?.status === 'active' || now?.status === 'trialing';
    if (paid && apiErrorReason(error) === NOT_PAST_DUE_REASON) {
      notify.success(t(NOTICE_KEYS.alreadyPaid), { id: PAYMENT_TOAST });
    } else {
      notifyWriteError(error, { id: PAYMENT_TOAST });
    }
  };

  const day = (iso: string) => isolateText(formatDate(iso, PLAN_DATE));
  const lines: Record<SubscriptionNoticeKind, string> = {
    renews: t(NOTICE_KEYS.renews, { date: day(subscription.currentPeriodEnd) }),
    ends: t(NOTICE_KEYS.ends, { date: day(subscription.currentPeriodEnd) }),
    trial: t(NOTICE_KEYS.trialEnds, {
      date: day(subscription.trialEnd ?? subscription.currentPeriodEnd),
    }),
    pastDue: t(NOTICE_KEYS.pastDue, { name: planName }),
    incomplete: t(NOTICE_KEYS.incomplete),
  };
  // A payment that failed reads as a warning; dates read plainly.
  const warning = kind === 'pastDue' || kind === 'incomplete';
  const Icon = warning ? TriangleAlert : Calendar;

  return (
    <div
      className={cn(
        'flex min-h-12 items-center gap-3 rounded-xl border px-4 py-2.5',
        warning ? TONE_CLASSES.butter.surface : 'bg-muted/30',
      )}
      data-testid="billing-notice"
      data-kind={kind}
    >
      <Icon aria-hidden className="size-4 shrink-0 opacity-70" />
      <p className="text-detail min-w-0 flex-1 text-pretty">
        {lines[kind]}
        {kind === 'pastDue' && payingCard ? (
          <span className="block" data-testid="billing-paying-card">
            {t(NOTICE_KEYS.pastDueCard, { card: cardEnding(payingCard, tSettings) })}
          </span>
        ) : null}
      </p>
      {kind === 'ends' && canManage ? (
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          isLoading={resume.isPending}
          onClick={() => resume.mutate(subscription.id)}
          data-testid="billing-resubscribe"
        >
          {t(NOTICE_KEYS.resubscribe)}
        </Button>
      ) : null}
      {kind === 'pastDue' && canManage && isStripeEnabled() ? (
        <Button
          size="sm"
          className="shrink-0"
          isLoading={retry.isPending}
          disabled={payHeld}
          onClick={() =>
            retry.mutate(subscription.id, {
              onSuccess: reportPayment,
              onError: (error) => void reportNotTried(error),
            })
          }
          data-testid="billing-pay-now"
        >
          {t(NOTICE_KEYS.payNow)}
        </Button>
      ) : null}
    </div>
  );
}
