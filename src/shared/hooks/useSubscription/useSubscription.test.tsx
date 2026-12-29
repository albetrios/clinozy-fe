import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getActiveSubscription,
  listBillingPlans,
  createSubscription,
  changeSubscriptionPlan,
  cancelSubscription,
  resumeSubscription,
} = vi.hoisted(() => ({
  getActiveSubscription: vi.fn(),
  listBillingPlans: vi.fn(),
  createSubscription: vi.fn(),
  changeSubscriptionPlan: vi.fn(),
  cancelSubscription: vi.fn(),
  resumeSubscription: vi.fn(),
}));
vi.mock('@/shared/api/billing-api.ts', () => ({
  getActiveSubscription,
  listBillingPlans,
  createSubscription,
  changeSubscriptionPlan,
  cancelSubscription,
  resumeSubscription,
}));
const { notifySuccess, notifyError } = vi.hoisted(() => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));
vi.mock('@/shared/notify/index.ts', () => ({
  notify: { success: notifySuccess, error: notifyError },
}));

import { billingQueryKeys } from '@/shared/api/billing-query-keys.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { meContextQueryKey } from '@/shared/tenancy/me-context.ts';

import {
  isPaymentReceivedRefusal,
  useBillingPlans,
  useCancelSubscription,
  useDropUnpaidPlan,
  useResumeSubscription,
  useSelectBillingPlan,
  useSubscription,
} from './useSubscription.ts';

const SUB = { id: 'sub_test', planId: 'pln_test', status: 'active' as const };

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.resetAllMocks();
  // The read is gated on `subscription:read` — a workspace without it can only
  // be answered 403, so the query is not sent at all. `useCan` also requires a
  // signed-in user, so both halves of the check have to be seeded.
  useAuthStore.setState({
    user: { id: 'usr_1', email: 'a@b.test', role: 'member' } as never,
  });
  useOrganizationStore.setState({ permissions: ['subscription:read'] });
});

describe('useSubscription', () => {
  it('loads getActiveSubscription data under the billing query key', async () => {
    getActiveSubscription.mockResolvedValue(SUB);
    const { result } = renderHook(() => useSubscription(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(SUB);
  });

  // The wasted round trip this gate exists to remove: it used to fire on every
  // dashboard load for a workspace that could only ever be refused.
  it('never asks when the caller lacks subscription:read', async () => {
    useOrganizationStore.setState({ permissions: [] });
    getActiveSubscription.mockResolvedValue(SUB);

    const { result } = renderHook(() => useSubscription(), { wrapper });

    await waitFor(() => expect(result.current.fetchStatus).toBe('idle'));
    expect(getActiveSubscription).not.toHaveBeenCalled();
  });
});

describe('useBillingPlans', () => {
  // The catalog needs no permission: a personal workspace reads it too.
  it('loads the plan catalog without subscription:read', async () => {
    useOrganizationStore.setState({ permissions: [] });
    const plans = [{ id: 'pln_free', name: 'Free' }];
    listBillingPlans.mockResolvedValue(plans);

    const { result } = renderHook(() => useBillingPlans(), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(plans);
    expect(listBillingPlans).toHaveBeenCalledOnce();
  });
});

describe('useSelectBillingPlan', () => {
  it('creates a subscription when none exists yet', async () => {
    getActiveSubscription.mockResolvedValue(null);
    createSubscription.mockResolvedValue({ id: 'sub_new', planId: 'pln_pro' });
    const { result } = renderHook(() => useSelectBillingPlan(), { wrapper });

    result.current.mutate({
      planId: 'pln_pro',
      planName: 'Pro',
      billingCycle: 'monthly',
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(createSubscription).toHaveBeenCalledWith({
      planId: 'pln_pro',
      billingCycle: 'monthly',
    });
    expect(changeSubscriptionPlan).not.toHaveBeenCalled();
    expect(notifySuccess).toHaveBeenCalledTimes(1);
  });

  it('changes the plan of the existing subscription (upgrade/downgrade)', async () => {
    getActiveSubscription.mockResolvedValue({ id: 'sub_1', planId: 'pln_free' });
    changeSubscriptionPlan.mockResolvedValue({ id: 'sub_1', planId: 'pln_pro' });
    const { result } = renderHook(() => useSelectBillingPlan(), { wrapper });

    result.current.mutate({
      planId: 'pln_pro',
      planName: 'Pro',
      billingCycle: 'monthly',
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(changeSubscriptionPlan).toHaveBeenCalledWith({
      subscriptionId: 'sub_1',
      planId: 'pln_pro',
    });
    expect(createSubscription).not.toHaveBeenCalled();
    // The plan's name, never its id.
    expect(notifySuccess.mock.calls[0]?.[0]).toBe('Switched to the Pro plan');
  });

  const CHOICE = { planId: 'pln_pro', planName: 'Pro', billingCycle: 'yearly' } as const;

  it('replaces a plan not paid yet on the picked cycle, and does not say it is on', async () => {
    getActiveSubscription.mockResolvedValue({ id: 'sub_1', status: 'incomplete' });
    changeSubscriptionPlan.mockResolvedValue({ id: 'sub_2', status: 'incomplete' });
    const { result } = renderHook(() => useSelectBillingPlan(), { wrapper });
    result.current.mutate({ ...CHOICE, replacesUnpaid: true });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(changeSubscriptionPlan).toHaveBeenCalledWith({
      subscriptionId: 'sub_1',
      planId: 'pln_pro',
      billingCycle: 'yearly',
      onlyIfUnpaid: true,
    });
    expect(notifySuccess.mock.calls[0]?.[0]).toBe(
      'Pro chosen. Confirm the payment to start it.',
    );
  });

  it('sends nothing when the plan seen as unpaid turns out to be paid', async () => {
    getActiveSubscription.mockResolvedValue({ id: 'sub_1', status: 'active' });
    const { result } = renderHook(() => useSelectBillingPlan(), { wrapper });
    const refused = result.current.mutateAsync({ ...CHOICE, replacesUnpaid: true });

    await expect(refused).rejects.toSatisfy(isPaymentReceivedRefusal);
    expect(changeSubscriptionPlan).not.toHaveBeenCalled();
  });

  it('refreshes everything the plan decides — me/context too, for the read-only notice', async () => {
    useOrganizationStore.setState({ organizationId: 'org_1' });
    const client = new QueryClient();
    const keys = [billingQueryKeys.invoices('org_1'), meContextQueryKey];
    for (const key of keys) client.setQueryData(key, []);
    getActiveSubscription.mockResolvedValue({ id: 'sub_1', planId: 'pln_free' });
    changeSubscriptionPlan.mockResolvedValue({ id: 'sub_1', planId: 'pln_pro' });
    const { result } = renderHook(() => useSelectBillingPlan(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });

    result.current.mutate({
      planId: 'pln_pro',
      planName: 'Pro',
      billingCycle: 'monthly',
    });

    await waitFor(() => {
      for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    });
  });

  it('claims nothing when the plan change fails', async () => {
    getActiveSubscription.mockResolvedValue({ id: 'sub_1', planId: 'pln_free' });
    changeSubscriptionPlan.mockRejectedValue(new Error('declined'));
    const { result } = renderHook(() => useSelectBillingPlan(), { wrapper });

    result.current.mutate({
      planId: 'pln_pro',
      planName: 'Pro',
      billingCycle: 'monthly',
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    // The screen words it (AccountBillingPanel), after reading the plan again.
    expect(notifySuccess).not.toHaveBeenCalled();
  });
});

describe('useDropUnpaidPlan', () => {
  const DROP = { subscriptionId: 'sub_1', planName: 'Pro' };

  it('drops the plan nobody paid, once for a double press', async () => {
    getActiveSubscription.mockResolvedValue({ id: 'sub_1', status: 'incomplete' });
    cancelSubscription.mockResolvedValue({ id: 'sub_1', status: 'canceled' });
    const { result } = renderHook(() => useDropUnpaidPlan(), { wrapper });
    await Promise.all([
      result.current.mutateAsync(DROP),
      result.current.mutateAsync(DROP),
    ]);

    expect(cancelSubscription).toHaveBeenCalledExactlyOnceWith('sub_1', {
      onlyIfUnpaid: true,
    });
    expect(notifySuccess).toHaveBeenCalledExactlyOnceWith(
      'The unpaid Pro plan was dropped. Nothing was charged.',
      expect.anything(),
    );
  });

  it('never ends a plan that got paid meanwhile', async () => {
    getActiveSubscription.mockResolvedValue({ id: 'sub_1', status: 'active' });
    const { result } = renderHook(() => useDropUnpaidPlan(), { wrapper });

    await expect(result.current.mutateAsync(DROP)).rejects.toSatisfy(
      isPaymentReceivedRefusal,
    );
    expect(cancelSubscription).not.toHaveBeenCalled();
  });
});

describe('useCancelSubscription', () => {
  it('cancels the subscription by id', async () => {
    cancelSubscription.mockResolvedValue({ ...SUB, cancelAtPeriodEnd: true });
    const { result } = renderHook(() => useCancelSubscription(), { wrapper });

    result.current.mutate('sub_test');

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(cancelSubscription).toHaveBeenCalledWith('sub_test');
  });

  it('confirms the cancellation — the one write here that costs money', async () => {
    // Regression: cancel and resume were the only mutations in the app with no
    // successMessage, so the dialog closed and nothing said it had worked.
    cancelSubscription.mockResolvedValue({ ...SUB, cancelAtPeriodEnd: true });
    const { result } = renderHook(() => useCancelSubscription(), { wrapper });

    result.current.mutate('sub_test');

    await waitFor(() => expect(notifySuccess).toHaveBeenCalledTimes(1));
    // One id for both directions of the switch: cancel → resume → cancel
    // replaces its confirmation instead of stacking contradicting ones.
    expect(notifySuccess).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ id: 'subscription-lifecycle' }),
    );
  });
});

describe('useResumeSubscription', () => {
  it('resumes the subscription by id', async () => {
    resumeSubscription.mockResolvedValue({ ...SUB, cancelAtPeriodEnd: false });
    const { result } = renderHook(() => useResumeSubscription(), { wrapper });

    result.current.mutate('sub_test');

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(resumeSubscription).toHaveBeenCalledWith('sub_test');
  });

  it('confirms the resume, under the same toast id', async () => {
    resumeSubscription.mockResolvedValue({ ...SUB, cancelAtPeriodEnd: false });
    const { result } = renderHook(() => useResumeSubscription(), { wrapper });

    result.current.mutate('sub_test');

    await waitFor(() => expect(notifySuccess).toHaveBeenCalledTimes(1));
    expect(notifySuccess).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ id: 'subscription-lifecycle' }),
    );
  });
});
