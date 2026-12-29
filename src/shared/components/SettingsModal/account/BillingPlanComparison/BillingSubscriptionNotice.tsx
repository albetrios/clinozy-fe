import { useTranslation } from 'react-i18next';

import { isolateText } from '@/lib/bidi-isolate.ts';
import { cn } from '@/lib/utils.ts';
import type {
  BillingPaymentRetry,
  BillingSubscription,
} from '@/shared/api/billing-contracts.ts';
import { TONE_CLASSES } from '@/shared/app/app-tones.ts';
import { isSafeExternalHttpsUrl } from '@/shared/auth/redirect-safety.ts';
import { isStripeEnabled } from '@/shared/billing/stripe-config.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { useLocaleFormat } from '@/shared/hooks/useLocaleFormat/index.ts';
import {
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
import { PLAN_DATE } from './plan-labels.ts';

const NOTICE_KEYS = BILLING_PLAN_KEYS.notice;

/** A payment that failed or has not gone through reads as a warning; dates read plainly. */
const NEEDS_ACTION: ReadonlySet<SubscriptionNoticeKind> = new Set([
  'pastDue',
  'incomplete',
]);

/** One toast for the payment: a second try replaces the first answer. */
const PAYMENT_TOAST = 'billing-retry-payment';

/** Opens Stripe's page in a new tab — or here, when the browser blocks one opened after a wait. */
function openPaymentPage(url: string) {
  const opened = window.open(url, '_blank');
  if (opened) opened.opener = null;
  else window.location.assign(url);
}

/** Props of {@link BillingSubscriptionNotice}. */
export interface BillingSubscriptionNoticeProps {
  subscription: BillingSubscription | null;
  /** The plan's name, for "Update your payment method to keep <plan>." */
  planName: string;
  /** "Resubscribe" and "Pay now" are a billing manager's acts; a member reads the notice alone. */
  canManage: boolean;
}

/**
 * The subscription's state in one line under the plan, the way Claude's billing page states it:
 * "Your plan renews on <day>.", "Your subscription will be canceled on <day>." with "Resubscribe"
 * beside it (the resume route), a trial's end, or a payment that needs attention — an overdue one
 * with "Pay now", which charges the default card again. Nothing on Free.
 */
export function BillingSubscriptionNotice({
  subscription,
  planName,
  canManage,
}: BillingSubscriptionNoticeProps) {
  const { t } = useTranslation(BILLING_PLAN_NS);
  const { formatDate } = useLocaleFormat();
  const resume = useResumeSubscription();
  const retry = useRetryOverduePayment();
  const kind = subscriptionNoticeKind(subscription);
  if (!subscription || !kind) return null;

  const reportPayment = ({
    status,
    failureMessage,
    nextActionUrl,
  }: BillingPaymentRetry) => {
    if (status === 'paid') {
      notify.success(t(NOTICE_KEYS.paid), { id: PAYMENT_TOAST });
    } else if (status === 'failed') {
      notify.error(failureMessage ?? t(NOTICE_KEYS.payFailed), { id: PAYMENT_TOAST });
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
  const warning = NEEDS_ACTION.has(kind);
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
      <p className="text-detail min-w-0 flex-1 text-pretty">{lines[kind]}</p>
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
          onClick={() => retry.mutate(subscription.id, { onSuccess: reportPayment })}
          data-testid="billing-pay-now"
        >
          {t(NOTICE_KEYS.payNow)}
        </Button>
      ) : null}
    </div>
  );
}
