import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import * as billingApi from '@/shared/api/billing-api.ts';
import type {
  BillingCycle,
  BillingSubscription,
} from '@/shared/api/billing-contracts.ts';
import { billingQueryKeys } from '@/shared/api/billing-query-keys.ts';
import {
  BILLING_PLAN_KEYS,
  BILLING_PLAN_NS,
} from '@/shared/components/SettingsModal/account/BillingPlanComparison/billing-plan.constants.ts';
import { AppError } from '@/shared/errors/AppError.ts';
import { apiErrorReason } from '@/shared/errors/errorHandler.ts';
import { useAppMutation } from '@/shared/hooks/useAppMutation/index.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import { useCan } from '@/shared/hooks/useCan/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { meContextQueryKey } from '@/shared/tenancy/me-context.ts';

/** One toast id for cancel + resume — the two directions of one switch. */
const SUBSCRIPTION_LIFECYCLE_TOAST = 'subscription-lifecycle';

/**
 * What a plan change, a cancel or a resume decides: everything read for the clinic's billing, and
 * me/context, which carries the plan's hold on the clinic (the read-only notice).
 */
const planDecides = (organizationId: string | null) => [
  billingQueryKeys.org(organizationId),
  meContextQueryKey,
];

/** clinozy-be's reason when a plan cannot be changed or dropped because its bill got paid. */
const PAYMENT_RECEIVED_REASON = 'subscription_payment_received';

/** Whether a plan was not changed or dropped because its payment had gone through. */
export function isPaymentReceivedRefusal(error: unknown): boolean {
  return error instanceof AppError
    ? error.code === PAYMENT_RECEIVED_REASON
    : apiErrorReason(error) === PAYMENT_RECEIVED_REASON;
}

/**
 * Reads again everything the plan decides, and answers the subscription as it stands now — for a
 * screen that has to know before it speaks (a refused change, a plan somebody else just paid).
 */
export function useRefreshPlan(): () => Promise<BillingSubscription | null> {
  const orgId = useOrganizationStore((s) => s.organizationId);
  const queryClient = useQueryClient();
  return useCallback(() => {
    for (const queryKey of planDecides(orgId)) {
      void queryClient.invalidateQueries({ queryKey });
    }
    return queryClient.fetchQuery({
      queryKey: billingQueryKeys.activeSubscription(orgId),
      queryFn: billingApi.getActiveSubscription,
      staleTime: 0,
    });
  }, [orgId, queryClient]);
}

/**
 * Active subscription for the current organization — query + plan mutations.
 * Server state only — never mirrored into Zustand (fe-file-structure.mdc).
 */
export function useSubscription() {
  const orgId = useOrganizationStore((s) => s.organizationId);
  /*
   * `GET /billing/subscriptions` requires `subscription:read`. Without it the
   * request can only ever answer 403, and it was firing on every dashboard load
   * for a workspace that will never be allowed to see it — a wasted round trip
   * and a 403 in the logs on a path where nothing is wrong. Asking only when the
   * caller may be answered is strictly better than asking and swallowing.
   *
   * The permission set arrives with the session context, so this starts false and
   * flips once it resolves; the query runs then, exactly as it would have.
   */
  const canReadSubscription = useCan({ permission: 'subscription:read' });
  return useAppQuery({
    queryKey: billingQueryKeys.activeSubscription(orgId),
    queryFn: billingApi.getActiveSubscription,
    enabled: canReadSubscription,
    // The billing panel renders a QueryBoundary for exactly this failure.
    notifyOnError: false,
  });
}

export function useBillingPlans() {
  return useAppQuery({
    queryKey: billingQueryKeys.plans(),
    queryFn: billingApi.listBillingPlans,
    // The plan grid is wrapped in a QueryBoundary.
    notifyOnError: false,
  });
}

/**
 * Puts a write's answer on the Billing screen at once, not with the next read: a replaced or dropped
 * plan's payment form must not stay up. Called inside the write, whose clinic is the one it was sent
 * for — a callback of the hook would already name the clinic switched to.
 */
function useShowSubscription() {
  const orgId = useOrganizationStore((s) => s.organizationId);
  const queryClient = useQueryClient();
  return <T extends BillingSubscription | null>(subscription: T): T => {
    queryClient.setQueryData(billingQueryKeys.activeSubscription(orgId), subscription);
    return subscription;
  };
}

/** A plan picked in the picker. */
export interface PlanChoice {
  planId: string;
  /** The plan's display name, for the confirmation: the answer carries its id alone. */
  planName: string;
  billingCycle: BillingCycle;
  /**
   * The confirm was read with no paid plan: none at all, or one not paid yet. Once there is a paid
   * one, the same request would be a prorated change nobody agreed to, so it is not sent.
   */
  nothingPaid?: boolean;
}

/**
 * Starts a plan or moves to another. While the plan awaits its first payment it is replaced, on the
 * picked cycle, by a new subscription with its own payment. The caller words a refusal
 * ({@link isPaymentReceivedRefusal} is not a failure).
 */
export function useSelectBillingPlan() {
  const orgId = useOrganizationStore((s) => s.organizationId);
  const show = useShowSubscription();
  return useAppMutation({
    mutationFn: async ({ planId, billingCycle, nothingPaid }: PlanChoice) => {
      const existing = await billingApi.getActiveSubscription();
      if (!existing) {
        return show(await billingApi.createSubscription({ planId, billingCycle }));
      }
      const unpaid = existing.status === 'incomplete';
      if (nothingPaid && !unpaid) {
        throw new AppError('The plan is paid', 409, PAYMENT_RECEIVED_REASON);
      }
      return show(
        await billingApi.changeSubscriptionPlan({
          subscriptionId: existing.id,
          planId,
          ...(unpaid && { billingCycle, onlyIfUnpaid: true }),
        }),
      );
    },
    invalidateKeys: planDecides(orgId),
    notifyOnError: false,
    successMessage: ({ status }, { planName }) =>
      status === 'incomplete'
        ? i18n.t(BILLING_PLAN_KEYS.payment.chosen, {
            ns: BILLING_PLAN_NS,
            plan: planName,
          })
        : i18n.t(ERRORS_KEYS.frontend.hooks.subscription.changePlanSuccess, {
            ns: ERRORS_NS,
            plan: planName,
          }),
  });
}

/**
 * Drops a plan that was never paid; clinozy-be ends it at once, and the clinic is on Free. The plan
 * is read first: the same route on a paid one would set it to end. The caller words a refusal
 * ({@link isPaymentReceivedRefusal} is not a failure).
 */
export function useDropUnpaidPlan() {
  const orgId = useOrganizationStore((s) => s.organizationId);
  const show = useShowSubscription();
  return useAppMutation({
    mutationFn: async ({
      subscriptionId,
    }: {
      subscriptionId: string;
      planName: string;
    }) => {
      const existing = await billingApi.getActiveSubscription();
      // Somebody else dropped it already: what was asked for is done.
      if (!existing) return show(null);
      if (existing.id === subscriptionId && existing.status !== 'incomplete') {
        throw new AppError('The plan is paid', 409, PAYMENT_RECEIVED_REASON);
      }
      const ended = await billingApi.cancelSubscription(subscriptionId, {
        onlyIfUnpaid: true,
      });
      return show(ended.status === 'canceled' ? null : ended);
    },
    invalidateKeys: planDecides(orgId),
    notifyOnError: false,
    toastId: SUBSCRIPTION_LIFECYCLE_TOAST,
    successMessage: (left, { planName }) =>
      left
        ? i18n.t(ERRORS_KEYS.frontend.hooks.subscription.cancelSuccess, { ns: ERRORS_NS })
        : i18n.t(BILLING_PLAN_KEYS.payment.dropped, {
            ns: BILLING_PLAN_NS,
            name: planName,
          }),
  });
}

/**
 * Cancel at period end. Both lifecycle mutations share one `toastId`: cancel and
 * resume are the two directions of the same switch, so flipping it twice must
 * replace the first confirmation rather than stack a contradicting pair.
 */
export function useCancelSubscription() {
  const orgId = useOrganizationStore((s) => s.organizationId);
  return useAppMutation({
    mutationFn: (subscriptionId: string) => billingApi.cancelSubscription(subscriptionId),
    invalidateKeys: planDecides(orgId),
    // Was silent: the dialog closed and NOTHING said the subscription had been
    // cancelled — the one write on this panel that costs the user money
    // (SET-14).
    successMessage: i18n.t(ERRORS_KEYS.frontend.hooks.subscription.cancelSuccess, {
      ns: ERRORS_NS,
    }),
    toastId: SUBSCRIPTION_LIFECYCLE_TOAST,
  });
}

export function useResumeSubscription() {
  const orgId = useOrganizationStore((s) => s.organizationId);
  return useAppMutation({
    mutationFn: (subscriptionId: string) => billingApi.resumeSubscription(subscriptionId),
    invalidateKeys: planDecides(orgId),
    successMessage: i18n.t(ERRORS_KEYS.frontend.hooks.subscription.resumeSuccess, {
      ns: ERRORS_NS,
    }),
    toastId: SUBSCRIPTION_LIFECYCLE_TOAST,
  });
}

/** Stripe reports a paid invoice to clinozy-be a few seconds later: when the plan is read again. */
const PAID_STATUS_SETTLES_MS = 5_000;

/**
 * Pays an overdue plan's invoice again. The caller says how it went (paid, refused, or a page to
 * confirm on) and why it could not be tried; a paid plan is read once more after {@link PAID_STATUS_SETTLES_MS}, when its status
 * and the clinic's read-only hold have moved.
 */
export function useRetryOverduePayment() {
  const orgId = useOrganizationStore((s) => s.organizationId);
  const queryClient = useQueryClient();
  return useAppMutation({
    mutationFn: (subscriptionId: string) =>
      billingApi.retryOverduePayment(subscriptionId),
    invalidateKeys: planDecides(orgId),
    notifyOnError: false,
    onSuccess: ({ status }) => {
      if (status !== 'paid') return;
      setTimeout(() => {
        for (const queryKey of planDecides(orgId)) {
          void queryClient.invalidateQueries({ queryKey });
        }
      }, PAID_STATUS_SETTLES_MS);
    },
  });
}
