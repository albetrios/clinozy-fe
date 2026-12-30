import { z } from 'zod';

import { isoDateString, publicId } from '@/core/types/wire.ts';

/** Subscription lifecycle status (normalized from clinozy-be uppercase wire values). */
export type BillingSubscriptionStatus =
  | 'active'
  | 'trialing'
  | 'past_due'
  | 'canceled'
  | 'paused'
  | 'unpaid'
  | 'incomplete'
  | 'incomplete_expired';

/** How often a subscription is billed. */
export type BillingCycle = 'monthly' | 'yearly';

/**
 * A plan's capability map as clinozy-be sends it (`billing.plans.features`): a key
 * per capability, a boolean toggle or a number/text value. Open by design — the
 * keys the UI knows are listed in the billing plan comparison's feature catalog.
 */
export type BillingPlanFeatures = Record<string, boolean | number | string>;

/** A purchasable plan as the plan comparison shows it: prices, seats and capability map. */
export type BillingPlan = {
  id: string;
  name: string;
  description: string | null;
  priceMonthly: number;
  /** Null when the plan does not offer annual billing. */
  priceYearly: number | null;
  currency: string;
  isActive: boolean;
  seatLimit: number | null;
  /** What the plan includes, keyed by capability. */
  features: BillingPlanFeatures;
};

/** The organization's subscription as the billing screens show it: plan, status, cycle and period dates. */
export type BillingSubscription = {
  id: string;
  planId: string | null;
  status:
    | 'active'
    | 'trialing'
    | 'past_due'
    | 'canceled'
    | 'paused'
    | 'unpaid'
    | 'incomplete'
    | 'incomplete_expired';
  billingCycle: BillingCycle;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEnd: string | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
  provider: string | null;
  seatsTotal: number | null;
  seatsUsed: number;
  createdAt: string;
  updatedAt: string;
};

/** Wire schemas — mirror clinozy-be billing serializers. */
export const billingPlanWireSchema = z.object({
  id: publicId('pln'),
  name: z.string(),
  description: z.string().nullable(),
  price_monthly: z.string(),
  price_yearly: z.string().nullable(),
  currency: z.string(),
  is_active: z.boolean(),
  features: z.record(z.string(), z.union([z.boolean(), z.number(), z.string()])),
  limits: z.object({
    seats: z.number().int().positive().nullable(),
  }),
  created_at: isoDateString,
  updated_at: isoDateString,
});

/** Validates a subscription as clinozy-be sends it (snake_case, public ids). */
export const billingSubscriptionWireSchema = z.object({
  id: publicId('sub'),
  plan_id: publicId('pln').nullable(),
  status: z.string(),
  billing_cycle: z.string(),
  current_period_start: isoDateString,
  current_period_end: isoDateString,
  trial_end: isoDateString.nullable(),
  cancel_at_period_end: z.boolean(),
  canceled_at: isoDateString.nullable(),
  provider: z.string().nullable(),
  seats_total: z.number().int().positive().nullable(),
  seats_used: z.number().int().nonnegative(),
  created_at: isoDateString,
  updated_at: isoDateString,
});

/** Validates the Stripe client-secret response used to confirm a card or payment. */
export const billingPaymentSetupWireSchema = z.object({
  client_secret: z.string().nullable(),
});

/**
 * Validates the first payment of a subscription that awaits it: the secret to pay with, or — once
 * its bill is paid at Stripe while the status has not moved yet — `payment_received` and no secret.
 * A server from before that field leaves it out: the payment can then still be made.
 */
export const billingSubscriptionPaymentSetupWireSchema =
  billingPaymentSetupWireSchema.extend({ payment_received: z.boolean().default(false) });

/** A card by what its holder reads on it. */
export type BillingCardName = Pick<BillingPaymentMethod, 'brand' | 'last4'>;

/** Validates how a retried overdue payment went; a refusal is an answer, not an error. */
export const billingPaymentRetryWireSchema = z.object({
  status: z.enum(['paid', 'failed', 'requires_action']),
  next_action_url: z.string().nullable(),
  failure_message: z.string().optional(),
  // Tolerated when missing: a charge that went through must never read as a failure for its name.
  card: z.object({ brand: z.string(), last4: z.string() }).nullish(),
});

/** How a retried overdue payment went. */
export type BillingPaymentRetry = {
  status: 'paid' | 'failed' | 'requires_action';
  /** Stripe's own page to confirm the payment on, for `requires_action`. */
  nextActionUrl: string | null;
  /** Why the card was refused, in the reader's language, for `failed`. */
  failureMessage: string | null;
  /** The card that was tried, when there was one. */
  card: BillingCardName | null;
};

/** An invoice as the billing screens show it, with amounts parsed to numbers. */
export type BillingInvoice = {
  id: string;
  invoiceNumber: string | null;
  status: 'void' | 'draft' | 'open' | 'paid' | 'uncollectible';
  amountDue: number;
  amountPaid: number;
  currency: string;
  createdAt: string;
  dueDate: string | null;
  hostedInvoiceUrl: string | null;
  invoicePdfUrl: string | null;
};

/** A saved payment card as the billing screens show it. */
export type BillingPaymentMethod = {
  id: string;
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
  isDefault: boolean;
};

/** Validates one invoice row as clinozy-be sends it (snake_case, amounts as strings). */
export const billingInvoiceWireSchema = z.object({
  id: z.string(),
  invoice_number: z.string().nullable(),
  status: z.string(),
  amount_due: z.string(),
  amount_paid: z.string(),
  currency: z.string(),
  created_at: isoDateString,
  due_date: isoDateString.nullable(),
  hosted_invoice_url: z.string().nullable(),
  invoice_pdf: z.string().nullable(),
});

/** Validates one saved payment card as clinozy-be sends it. */
export const billingPaymentMethodWireSchema = z.object({
  id: z.string(),
  brand: z.string(),
  last4: z.string(),
  exp_month: z.number().int(),
  exp_year: z.number().int(),
  is_default: z.boolean(),
});
