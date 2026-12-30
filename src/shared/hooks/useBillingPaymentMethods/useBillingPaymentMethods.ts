import * as billingApi from '@/shared/api/billing-api.ts';
import { billingQueryKeys } from '@/shared/api/billing-query-keys.ts';
import {
  useAppMutation,
  type WriteReportOptions,
} from '@/shared/hooks/useAppMutation/index.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

export function useBillingPaymentMethods(enabled = true) {
  const orgId = useOrganizationStore((s) => s.organizationId);
  return useAppQuery({
    queryKey: billingQueryKeys.paymentMethods(orgId),
    queryFn: billingApi.listBillingPaymentMethods,
    enabled,
    // The card renders a QueryBoundary for exactly this failure.
    notifyOnError: false,
  });
}

/**
 * Makes a saved card the one the plan is charged to; the caller names the card in its toast, and
 * says a failure itself with `notifyOnError: false`.
 */
export function useMakeDefaultPaymentMethod({
  notifyOnError = true,
}: Pick<WriteReportOptions, 'notifyOnError'> = {}) {
  const orgId = useOrganizationStore((s) => s.organizationId);
  return useAppMutation({
    mutationFn: (paymentMethodId: string) =>
      billingApi.makeDefaultPaymentMethod(paymentMethodId),
    notifyOnError,
    invalidateKeys: [billingQueryKeys.paymentMethods(orgId)],
  });
}

/** Removes a saved card; the caller names the card in its toast. */
export function useRemovePaymentMethod() {
  const orgId = useOrganizationStore((s) => s.organizationId);
  return useAppMutation({
    mutationFn: (paymentMethodId: string) =>
      billingApi.removePaymentMethod(paymentMethodId),
    invalidateKeys: [billingQueryKeys.paymentMethods(orgId)],
  });
}
