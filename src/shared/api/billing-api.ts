import type { z } from 'zod';

import { API_BASE_PATH } from '@/core/config/constants.ts';
import { api } from '@/core/http/api.ts';
import { apiClient } from '@/core/http/fetch-client.ts';
import { parseListTolerant } from '@/lib/parse-list-tolerant.ts';
import type {
  BillingCycle,
  BillingInvoice,
  BillingPaymentMethod,
  BillingPaymentRetry,
  BillingPlan,
  BillingSubscription,
  BillingSubscriptionStatus,
} from '@/shared/api/billing-contracts.ts';
import {
  billingInvoiceWireSchema,
  billingPaymentMethodWireSchema,
  billingPaymentRetryWireSchema,
  billingPaymentSetupWireSchema,
  billingPlanWireSchema,
  billingSubscriptionPaymentSetupWireSchema,
  billingSubscriptionWireSchema,
} from '@/shared/api/billing-contracts.ts';
import { fetchAllPages } from '@/shared/api/fetch-all-pages.ts';
import { isHttpError } from '@/shared/errors/HttpError.ts';

const BILLING_API = `${API_BASE_PATH}/billing`;

const TERMINAL_SUBSCRIPTION_STATUSES = new Set<BillingSubscriptionStatus>([
  'canceled',
  'incomplete_expired',
]);

function parseMoneyToCents(value: string): number {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
}

function normalizeBillingCycle(value: string): BillingCycle {
  return value.toLowerCase() === 'yearly' ? 'yearly' : 'monthly';
}

function normalizeSubscriptionStatus(value: string): BillingSubscriptionStatus {
  const normalized = value.toLowerCase();
  switch (normalized) {
    case 'active':
    case 'trialing':
    case 'past_due':
    case 'canceled':
    case 'paused':
    case 'unpaid':
    case 'incomplete':
    case 'incomplete_expired':
      return normalized;
    default:
      return 'active';
  }
}

function toBillingPlan(w: z.infer<typeof billingPlanWireSchema>): BillingPlan {
  return {
    id: w.id,
    name: w.name,
    description: w.description,
    priceMonthly: parseMoneyToCents(w.price_monthly),
    priceYearly: w.price_yearly === null ? null : parseMoneyToCents(w.price_yearly),
    currency: w.currency.toLowerCase(),
    isActive: w.is_active,
    seatLimit: w.limits.seats,
    features: w.features,
  };
}

function toBillingSubscription(
  w: z.infer<typeof billingSubscriptionWireSchema>,
): BillingSubscription {
  return {
    id: w.id,
    planId: w.plan_id,
    status: normalizeSubscriptionStatus(w.status),
    billingCycle: normalizeBillingCycle(w.billing_cycle),
    currentPeriodStart: w.current_period_start,
    currentPeriodEnd: w.current_period_end,
    trialEnd: w.trial_end,
    cancelAtPeriodEnd: w.cancel_at_period_end,
    canceledAt: w.canceled_at,
    provider: w.provider,
    seatsTotal: w.seats_total,
    seatsUsed: w.seats_used,
    createdAt: w.created_at,
    updatedAt: w.updated_at,
  };
}

function normalizeInvoiceStatus(value: string): BillingInvoice['status'] {
  const normalized = value.toLowerCase();
  if (
    normalized === 'draft' ||
    normalized === 'open' ||
    normalized === 'paid' ||
    normalized === 'void' ||
    normalized === 'uncollectible'
  ) {
    return normalized;
  }
  return 'draft';
}

function toBillingInvoice(w: z.infer<typeof billingInvoiceWireSchema>): BillingInvoice {
  return {
    id: w.id,
    invoiceNumber: w.invoice_number,
    status: normalizeInvoiceStatus(w.status),
    amountDue: parseMoneyToCents(w.amount_due),
    amountPaid: parseMoneyToCents(w.amount_paid),
    currency: w.currency.toLowerCase(),
    createdAt: w.created_at,
    dueDate: w.due_date,
    hostedInvoiceUrl: w.hosted_invoice_url,
    invoicePdfUrl: w.invoice_pdf,
  };
}

function toBillingPaymentMethod(
  w: z.infer<typeof billingPaymentMethodWireSchema>,
): BillingPaymentMethod {
  return {
    id: w.id,
    brand: w.brand,
    last4: w.last4,
    expMonth: w.exp_month,
    expYear: w.exp_year,
    isDefault: w.is_default,
  };
}

/** Fetches the pricing catalog of plans, skipping malformed rows. */
export async function listBillingPlans(): Promise<BillingPlan[]> {
  const res = await apiClient.get<unknown>(`${BILLING_API}/plans`);
  // Tolerant parse: one malformed plan row must not blank the whole pricing
  // catalog — drop it (logged) and render the rest.
  return parseListTolerant(billingPlanWireSchema, res.data, 'billing-plans').map(
    toBillingPlan,
  );
}

async function listSubscriptions(): Promise<BillingSubscription[]> {
  const res = await apiClient.get<unknown>(`${BILLING_API}/subscriptions`);
  return parseListTolerant(
    billingSubscriptionWireSchema,
    res.data,
    'billing-subscriptions',
  ).map(toBillingSubscription);
}

/**
 * First non-terminal subscription for the active organization, if any.
 *
 * A personal workspace (and any context without billing access) is **forbidden**
 * from reading subscriptions — the backend answers `403`. That means "no active
 * subscription", not a failure: treat it as `null` so the billing panel renders
 * the no-plan state instead of a dead-end "couldn't load billing" error whose
 * Retry can never succeed.
 */
export async function getActiveSubscription(): Promise<BillingSubscription | null> {
  let subscriptions: BillingSubscription[];
  try {
    subscriptions = await listSubscriptions();
  } catch (error) {
    if (isHttpError(error) && error.status === 403) return null;
    throw error;
  }
  return (
    subscriptions.find(
      (subscription) => !TERMINAL_SUBSCRIPTION_STATUSES.has(subscription.status),
    ) ?? null
  );
}

/** Subscribes the organization to a plan on a monthly or yearly cycle. */
export async function createSubscription(input: {
  planId: string;
  billingCycle: BillingCycle;
}): Promise<BillingSubscription> {
  const res = await apiClient.post<unknown>(`${BILLING_API}/subscriptions`, {
    plan_id: input.planId,
    billing_cycle: input.billingCycle,
  });
  return toBillingSubscription(billingSubscriptionWireSchema.parse(res.data));
}

/**
 * Moves a subscription to another plan. A paid one keeps the cycle it was created on; one still
 * waiting for its first payment is replaced, on `billingCycle`, and the answer is the NEW
 * subscription with its own id.
 */
export async function changeSubscriptionPlan(input: {
  subscriptionId: string;
  planId: string;
  /** Only for a subscription not paid yet: a paid one refuses another cycle. */
  billingCycle?: BillingCycle;
  /** Change nothing (`409 subscription_payment_received`) once the plan is no longer unpaid. */
  onlyIfUnpaid?: boolean;
}): Promise<BillingSubscription> {
  const res = await api.post('/billing/subscriptions/{subscription_id}/change-plan', {
    params: { subscription_id: input.subscriptionId },
    body: {
      plan_id: input.planId,
      ...(input.billingCycle && { billing_cycle: input.billingCycle }),
      ...(input.onlyIfUnpaid && { only_if_unpaid: true }),
    },
  });
  return toBillingSubscription(billingSubscriptionWireSchema.parse(res.data));
}

/**
 * Cancels an organization subscription and returns its updated state. `onlyIfUnpaid` drops a plan
 * nobody paid, and ends nothing (`409 subscription_payment_received`) once it is no longer unpaid.
 */
export async function cancelSubscription(
  subscriptionId: string,
  { onlyIfUnpaid = false }: { onlyIfUnpaid?: boolean } = {},
): Promise<BillingSubscription> {
  const res = await api.post('/billing/subscriptions/{subscription_id}/cancel', {
    params: { subscription_id: subscriptionId },
    body: onlyIfUnpaid ? { only_if_unpaid: true } : null,
  });
  return toBillingSubscription(billingSubscriptionWireSchema.parse(res.data));
}

/** Undoes a scheduled cancellation and returns the subscription's updated state. */
export async function resumeSubscription(
  subscriptionId: string,
): Promise<BillingSubscription> {
  const res = await apiClient.post<unknown>(
    `${BILLING_API}/subscriptions/${encodeURIComponent(subscriptionId)}/resume`,
  );
  return toBillingSubscription(billingSubscriptionWireSchema.parse(res.data));
}

/**
 * Fetches where the first payment of a subscription stands: the Stripe client secret to pay with,
 * or that the payment is already in (no secret then).
 */
export async function getSubscriptionPaymentSetup(
  subscriptionId: string,
): Promise<{ clientSecret: string | null; paymentReceived: boolean }> {
  const res = await apiClient.get<unknown>(
    `${BILLING_API}/subscriptions/${encodeURIComponent(subscriptionId)}/payment-setup`,
  );
  const wire = billingSubscriptionPaymentSetupWireSchema.parse(res.data);
  return { clientSecret: wire.client_secret, paymentReceived: wire.payment_received };
}

/** Fetches the organization's full invoice history, following every page of the backend cursor. */
export async function listBillingInvoices(): Promise<BillingInvoice[]> {
  // Follow the backend cursor (`meta.pagination.next`) so a customer with more
  // than one Stripe page of invoices sees their full history — not just the
  // latest page. Rows are parsed tolerantly per page (a single malformed invoice
  // — an unexpected Stripe field on one row — must not blank the whole history).
  const rows = await fetchAllPages(
    `${BILLING_API}/invoices`,
    billingInvoiceWireSchema,
    'billing-invoices',
  );
  return rows.map(toBillingInvoice);
}

/** Fetches the organization's saved payment cards, skipping malformed rows. */
export async function listBillingPaymentMethods(): Promise<BillingPaymentMethod[]> {
  const res = await apiClient.get<unknown>(`${BILLING_API}/payment-methods`);
  return parseListTolerant(
    billingPaymentMethodWireSchema,
    res.data,
    'billing-payment-methods',
  ).map(toBillingPaymentMethod);
}

/** Starts adding a card and returns the Stripe SetupIntent client secret to confirm it with. */
export async function createPaymentMethodSetup(): Promise<{
  clientSecret: string | null;
}> {
  const res = await apiClient.post<unknown>(`${BILLING_API}/payment-methods/setup`);
  const wire = billingPaymentSetupWireSchema.parse(res.data);
  return { clientSecret: wire.client_secret };
}

/**
 * Charges an overdue subscription's unpaid invoice again with the default card. A refused card is
 * an answer (`failed`), not an error. Each call sends a new `X-Idempotency-Key`, so a new try after
 * a refusal is a new charge; an invoice already paid is never charged twice.
 */
export async function retryOverduePayment(
  subscriptionId: string,
): Promise<BillingPaymentRetry> {
  const res = await apiClient.post<unknown>(
    `${BILLING_API}/subscriptions/${encodeURIComponent(subscriptionId)}/retry-payment`,
  );
  const wire = billingPaymentRetryWireSchema.parse(res.data);
  return {
    status: wire.status,
    nextActionUrl: wire.next_action_url,
    failureMessage: wire.failure_message ?? null,
    card: wire.card ?? null,
  };
}

/** Makes a saved card the one the plan is charged to. */
export async function makeDefaultPaymentMethod(paymentMethodId: string): Promise<void> {
  await apiClient.post<unknown>(
    `${BILLING_API}/payment-methods/${encodeURIComponent(paymentMethodId)}/default`,
  );
}

/** Removes a saved card; clinozy-be refuses the one the plan is charged to. */
export async function removePaymentMethod(paymentMethodId: string): Promise<void> {
  await apiClient.delete<unknown>(
    `${BILLING_API}/payment-methods/${encodeURIComponent(paymentMethodId)}`,
  );
}
