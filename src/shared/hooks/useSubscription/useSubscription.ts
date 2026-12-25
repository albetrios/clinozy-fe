import { useQueryClient } from '@tanstack/react-query';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import * as billingApi from '@/shared/api/billing-api.ts';
import type { BillingCycle } from '@/shared/api/billing-contracts.ts';
import { billingQueryKeys } from '@/shared/api/billing-query-keys.ts';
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

export function useSelectBillingPlan() {
  const orgId = useOrganizationStore((s) => s.organizationId);
  return useAppMutation({
    mutationFn: async ({
      planId,
      billingCycle,
    }: {
      planId: string;
      billingCycle: BillingCycle;
      /** The plan's display name, for the confirmation: the answer carries its id alone. */
      planName: string;
    }) => {
      const existing = await billingApi.getActiveSubscription();
      if (existing) {
        return billingApi.changeSubscriptionPlan({
          subscriptionId: existing.id,
          planId,
        });
      }
      return billingApi.createSubscription({ planId, billingCycle });
    },
    invalidateKeys: planDecides(orgId),
    successMessage: (_subscription, { planName }) =>
      i18n.t(ERRORS_KEYS.frontend.hooks.subscription.changePlanSuccess, {
        ns: ERRORS_NS,
        plan: planName,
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
 * confirm on); a paid plan is read once more after {@link PAID_STATUS_SETTLES_MS}, when its status
 * and the clinic's read-only hold have moved.
 */
export function useRetryOverduePayment() {
  const orgId = useOrganizationStore((s) => s.organizationId);
  const queryClient = useQueryClient();
  return useAppMutation({
    mutationFn: (subscriptionId: string) =>
      billingApi.retryOverduePayment(subscriptionId),
    invalidateKeys: planDecides(orgId),
    toastId: SUBSCRIPTION_LIFECYCLE_TOAST,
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
