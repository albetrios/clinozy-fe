import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef } from 'react';

import { type PaymentOutcome, paymentOutcomeOf } from '@/lib/billing/stripe-intent.ts';
import * as billingApi from '@/shared/api/billing-api.ts';
import type { BillingSubscription } from '@/shared/api/billing-contracts.ts';
import { billingQueryKeys } from '@/shared/api/billing-query-keys.ts';
import { getStripePromise } from '@/shared/billing/load-stripe.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

/** How often a payment that is on its way is looked at again: every 3 s for two minutes, then 15 s. */
const LOOK_AGAIN_MS = { soon: 3_000, later: 15_000, soonFor: 120_000 } as const;

/** How long Stripe.js may take to say where a payment stands before the form opens without it. */
const STRIPE_READ_DEADLINE_MS = 8_000;

/**
 * Where the first payment of a plan stands: a form to pay with (and why the last try was refused),
 * an outcome nobody can pay again, `unavailable` when there is nothing to pay with, or `moved` when
 * the subscription itself was found to have changed (it is being read again).
 */
type FirstPaymentStanding =
  | { state: 'form'; clientSecret: string; refusal: string | null }
  | { state: PaymentOutcome | 'unavailable' }
  | { state: 'moved' };

/** What the Billing screen knows of a plan's first payment. */
export type FirstPayment =
  Exclude<FirstPaymentStanding, { state: 'moved' }> | { state: 'none' | 'checking' };

/** The payment as Stripe has it, or `null` when Stripe.js cannot say (in time). */
async function readPaymentIntent(clientSecret: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), STRIPE_READ_DEADLINE_MS);
  });
  const read = async () => {
    const stripe = await getStripePromise();
    const answer = await stripe?.retrievePaymentIntent(clientSecret);
    return answer?.paymentIntent ?? null;
  };
  try {
    return await Promise.race([read(), deadline]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** How often a read of the subscription starts over because another one landed meanwhile. */
const SUBSCRIPTION_READ_TRIES = 3;

/**
 * Reads the subscription as it is now into the cache the Billing screen shows, and answers what that
 * cache then holds — so nobody acts on a plan the screen does not show. An answer that landed in the
 * meantime may be newer (a plan changed or dropped) or older (a read that started earlier), so the
 * read starts over.
 */
async function readSubscriptionNow({
  queryClient,
  organizationId,
}: {
  queryClient: QueryClient;
  organizationId: string | null;
}): Promise<BillingSubscription | null> {
  const queryKey = billingQueryKeys.activeSubscription(organizationId);
  const landed = () => queryClient.getQueryState(queryKey)?.dataUpdateCount;
  for (let left = SUBSCRIPTION_READ_TRIES; left > 0; left -= 1) {
    const before = landed();
    const subscription = await billingApi.getActiveSubscription();
    if (landed() === before) {
      queryClient.setQueryData(queryKey, subscription);
      return subscription;
    }
  }
  return queryClient.getQueryData<BillingSubscription | null>(queryKey) ?? null;
}

/**
 * What stays true when Stripe.js cannot say where the payment with this secret stands. Silence is
 * not "still to be paid": a payment known to be in, on its way or closed stays so, and the form
 * opens without Stripe's word only on a first read.
 */
function standingWithoutStripe(
  known: FirstPaymentStanding | undefined,
  clientSecret: string,
): FirstPaymentStanding {
  const kept =
    known?.state === 'received' ||
    known?.state === 'processing' ||
    known?.state === 'gone' ||
    (known?.state === 'form' && known.clientSecret === clientSecret);
  return kept ? known : { state: 'form', clientSecret, refusal: null };
}

async function readFirstPayment({
  subscriptionId,
  known,
  ...cache
}: {
  subscriptionId: string;
  /** The standing read last. */
  known: FirstPaymentStanding | undefined;
  queryClient: QueryClient;
  organizationId: string | null;
}): Promise<FirstPaymentStanding> {
  const { clientSecret, paymentReceived } =
    await billingApi.getSubscriptionPaymentSetup(subscriptionId);
  if (paymentReceived) return { state: 'received' };
  if (clientSecret) {
    const intent = await readPaymentIntent(clientSecret);
    if (!intent) return standingWithoutStripe(known, clientSecret);
    const outcome = paymentOutcomeOf(intent);
    if (!outcome) {
      const refusal = intent.last_payment_error?.message ?? null;
      return { state: 'form', clientSecret, refusal };
    }
    if (outcome !== 'gone') return { state: outcome };
  }
  // Nothing to pay with: the plan was paid, changed or dropped meanwhile — or something is wrong.
  const now = await readSubscriptionNow(cache);
  if (now?.id !== subscriptionId || now.status !== 'incomplete')
    return { state: 'moved' };
  return { state: clientSecret ? 'gone' : 'unavailable' };
}

/**
 * The first payment of a plan that is `incomplete`: what to show for it, and — once it is paid —
 * the look again until the plan is on. The status itself only ever comes from clinozy-be, which has
 * it from Stripe's message; that message can take seconds or minutes, and a reload, a second tab
 * and a second person all land here in between.
 *
 * One look at a time, none while the tab is hidden, none after the screen is gone. A look that
 * fails says nothing: the next one follows.
 */
export function useFirstPayment({
  subscription,
  enabled,
  onSettled,
}: {
  subscription: BillingSubscription | null;
  /** Payments are on in this build. */
  enabled: boolean;
  /** The awaited plan is no longer `incomplete`: paid and on, or ended. */
  onSettled: (subscription: BillingSubscription) => void;
}) {
  const organizationId = useOrganizationStore((s) => s.organizationId);
  const queryClient = useQueryClient();
  const awaited = enabled && subscription?.status === 'incomplete' ? subscription : null;
  const awaitedId = awaited?.id ?? null;
  const queryKey = billingQueryKeys.paymentSetup(organizationId, awaitedId);
  const query = useAppQuery({
    queryKey,
    queryFn: () =>
      readFirstPayment({
        subscriptionId: awaitedId ?? '',
        known: queryClient.getQueryData<FirstPaymentStanding>(queryKey),
        queryClient,
        organizationId,
      }),
    enabled: awaitedId !== null,
    // A tab left open on the form learns that the bill was paid elsewhere when it is looked at.
    staleTime: 0,
    refetchOnWindowFocus: true,
    // The secret opens a payment: it is not kept once the screen is gone.
    gcTime: 0,
    // Said in place, with "Try again".
    notifyOnError: false,
  });

  let payment: FirstPayment = { state: 'none' };
  if (awaitedId !== null) {
    if (query.data && query.data.state !== 'moved') payment = query.data;
    else if (query.isError && !query.isFetching) payment = { state: 'unavailable' };
    else payment = { state: 'checking' };
  }
  const waiting = payment.state === 'received' || payment.state === 'processing';

  const lookAgain = useEffectEvent(async () => {
    const now = await readSubscriptionNow({ queryClient, organizationId });
    // Being processed is not paid: only the payment itself says when that turns.
    if (now?.id === awaitedId && payment.state === 'processing') await query.refetch();
  });

  useEffect(() => {
    if (!waiting) return;
    const startedAt = Date.now();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const plan = () => {
      const soon = Date.now() - startedAt < LOOK_AGAIN_MS.soonFor;
      timer = setTimeout(look, soon ? LOOK_AGAIN_MS.soon : LOOK_AGAIN_MS.later);
    };
    const look = async () => {
      if (document.visibilityState !== 'hidden') {
        try {
          await lookAgain();
        } catch {
          // The next look asks again.
        }
      }
      if (!stopped) plan();
    };
    plan();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [waiting]);

  // Told once, and only to a screen that was waiting: not on every visit to a paid plan.
  const waitedForRef = useRef<string | null>(null);
  const tellSettled = useEffectEvent(onSettled);
  useEffect(() => {
    if (waiting) {
      waitedForRef.current = awaitedId;
      return;
    }
    if (!subscription || subscription.id !== waitedForRef.current) return;
    if (subscription.status === 'incomplete') return;
    waitedForRef.current = null;
    tellSettled(subscription);
  }, [waiting, awaitedId, subscription]);

  /** What the form, or a refused change, learnt about the payment. */
  const settle = async (outcome: PaymentOutcome) => {
    // An answer still under way was asked before this one was known.
    await queryClient.cancelQueries({ queryKey, exact: true });
    const known: FirstPaymentStanding = { state: outcome };
    queryClient.setQueryData(queryKey, known);
    if (outcome === 'gone')
      await queryClient.invalidateQueries({ queryKey, exact: true });
  };

  return {
    payment,
    settle,
    /** Asks again after `unavailable`. */
    retry: () => void query.refetch(),
  };
}
