import { useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  readStripeBillingReturnParams,
  stripeReturnCleanupNavigation,
} from '@/lib/billing/stripe-return.ts';
import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import { cn } from '@/lib/utils.ts';
import type {
  BillingCycle,
  BillingPlan,
  BillingSubscription,
} from '@/shared/api/billing-contracts.ts';
import { isStripeEnabled } from '@/shared/billing/stripe-config.ts';
import { TonePill } from '@/shared/components/Cells/TonePill/index.ts';
import { PanelSkeleton } from '@/shared/components/PanelSkeleton/index.ts';
import { QueryBoundary } from '@/shared/components/QueryBoundary/index.ts';
import { SettingsCard } from '@/shared/components/SettingsCard/index.ts';
import { BillingCancellationSection } from '@/shared/components/SettingsModal/account/BillingCancellationSection/index.ts';
import { BillingInvoicesTable } from '@/shared/components/SettingsModal/account/BillingInvoicesTable/index.ts';
import { BillingPaymentMethods } from '@/shared/components/SettingsModal/account/BillingPaymentMethods/index.ts';
import {
  bestYearlySavingsPercent,
  BILLING_PLAN_KEYS,
  BILLING_PLAN_NS,
  BillingCurrentPlan,
  BillingFirstPayment,
  BillingPlanChangeConfirm,
  BillingPlanPicker,
  BillingSubscriptionNotice,
  currentPlanOf,
  cycleOf,
  isFreePlan,
  isUnpaidPlan,
  sortPlansForComparison,
} from '@/shared/components/SettingsModal/account/BillingPlanComparison/index.ts';
import {
  SETTINGS_KEYS,
  SETTINGS_NS,
} from '@/shared/components/SettingsModal/settings.constants.ts';
import { SettingsSectionHeader } from '@/shared/components/SettingsModal/SettingsPanelShell.tsx';
import { StripePaymentForm } from '@/shared/components/StripePaymentForm/index.ts';
import { SectionErrorBoundary } from '@/shared/components/WidgetErrorBoundary/index.ts';
import { notifyWriteError } from '@/shared/errors/errorHandler.ts';
import { isHttpError } from '@/shared/errors/HttpError.ts';
import { useBillingPaymentMethods } from '@/shared/hooks/useBillingPaymentMethods/index.ts';
import { useAccessResolved, useCan } from '@/shared/hooks/useCan/index.ts';
import {
  type FirstPayment,
  isPaymentReceivedRefusal,
  useBillingPlans,
  useCancelSubscription,
  useDropUnpaidPlan,
  useFirstPayment,
  useRefreshPlan,
  useSelectBillingPlan,
  useSubscription,
} from '@/shared/hooks/useSubscription/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

const BILLING_KEYS = SETTINGS_KEYS.panels.billing;

/** One toast for a plan that was not changed or dropped, and one for the plan turning on. */
const PLAN_REFUSED_TOAST = 'billing-plan-refused';
const PLAN_ACTIVE_TOAST = 'billing-plan-active';

/** The plan's last payment did not go through: the card on file was refused. */
function isOverdue(sub: BillingSubscription | null): boolean {
  return sub?.status === 'past_due' || sub?.status === 'unpaid';
}

/**
 * What the reader was choosing on: the subscription, whether it was paid, and whether its payment
 * was under way. The words of the picker and its confirm hold for exactly this, so both close when
 * it changes, and a move is sent for what was read — never for what the plan became meanwhile.
 */
interface ChoiceBasis {
  subscriptionId: string | null;
  unpaid: boolean;
  paymentUnderWay: boolean;
}

/** The payment cannot be made as it stands, so the same plan can be chosen again. */
const DEAD_END_STATES: ReadonlySet<FirstPayment['state']> = new Set([
  'gone',
  'unavailable',
  'none',
]);

/** The segmented track's classes (the room tabs', H:1086): a 36px `muted` track of 28px segments. */
const CYCLE_TRACK =
  'bg-muted border-muted inline-flex h-9 items-center gap-0.5 self-start rounded-lg border p-0.75';
const CYCLE_SEGMENT =
  'text-detail inline-flex h-7 items-center rounded-md px-3 font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150';

/**
 * Monthly · Yearly, on the room tabs' segmented track: the picked segment is the
 * card with its 1px ring, the other the strong muted ink. Each segment states
 * whether it is the one in force (`aria-pressed`). Yearly says what it saves —
 * "Save up to N%", the best saving any plan offers — as Claude's switch does.
 */
function BillingCycleSwitch({
  value,
  savingsPercent,
  onChange,
}: {
  value: BillingCycle;
  savingsPercent: number | null;
  onChange: (cycle: BillingCycle) => void;
}) {
  const { t } = useTranslation(SETTINGS_NS);
  const { t: tPlan } = useTranslation(BILLING_PLAN_NS);
  return (
    <fieldset className={CYCLE_TRACK} data-testid="billing-cycle-toggle">
      <legend className="sr-only">{t(BILLING_KEYS.cycleLegend)}</legend>
      {(['monthly', 'yearly'] as const).map((cycle) => (
        <button
          key={cycle}
          type="button"
          aria-pressed={value === cycle}
          onClick={() => onChange(cycle)}
          data-testid={`billing-cycle-${cycle}`}
          className={cn(
            CYCLE_SEGMENT,
            value === cycle
              ? 'bg-card text-foreground ring-border shadow-(--elevation-control) ring-1'
              : 'text-muted-foreground-strong hover:bg-background/55 hover:text-foreground',
          )}
        >
          {t(cycle === 'monthly' ? BILLING_KEYS.monthly : BILLING_KEYS.yearly)}
          {cycle === 'yearly' && savingsPercent !== null ? (
            <TonePill
              tone="sage"
              size="xs"
              className="ms-1.5"
              data-testid="billing-cycle-savings"
            >
              {tPlan(BILLING_PLAN_KEYS.plan.saveUpTo, { percent: savingsPercent })}
            </TonePill>
          ) : null}
        </button>
      ))}
    </fieldset>
  );
}

/**
 * The plan moves of the Billing screen — pick, change, end, drop — with the cycle they are made on.
 * Each says itself what came of it.
 */
function usePlanMoves({
  sub,
  planName,
  refreshPlan,
  settle,
}: {
  sub: BillingSubscription | null;
  planName: string;
  refreshPlan: ReturnType<typeof useRefreshPlan>;
  settle: ReturnType<typeof useFirstPayment>['settle'];
}) {
  const selectPlan = useSelectBillingPlan();
  const cancelSubscription = useCancelSubscription();
  const dropUnpaid = useDropUnpaidPlan();
  const unpaid = isUnpaidPlan(sub);
  /** The cycle pressed on the switch; until then the unpaid plan's own, else monthly. */
  const [chosenCycle, setChosenCycle] = useState<BillingCycle | null>(null);
  // A paid subscription keeps the cycle it was created on (clinozy-be refuses another). So the cycle
  // is chosen only before one is paid, and every card is priced on it after.
  const canPickCycle = !sub || unpaid;
  const billingCycle =
    (canPickCycle ? chosenCycle : null) ?? sub?.billingCycle ?? 'monthly';
  /**
   * Which plan button the user actually pressed. `selectPlan.isPending` is one
   * flag for the whole grid, so every plan greyed out together and none of them
   * showed a spinner - the click read as "the page froze" (SET-13).
   */
  const [pendingPlanId, setPendingPlanId] = useState<string | null>(null);

  /** A plan that was not changed or dropped: read it again, say why; resolves whether it is paid. */
  async function reportNotChanged(error: unknown): Promise<boolean> {
    // Without an answer the plan stays as it was seen; the refusal itself says enough.
    const now = await refreshPlan().catch(() => sub);
    if (!isPaymentReceivedRefusal(error)) {
      notifyWriteError(error, { id: PLAN_REFUSED_TOAST });
      return false;
    }
    // Not a failure: the money is in. The page waits for the plan as after paying here.
    if (now?.id === sub?.id && isUnpaidPlan(now)) await settle('received');
    notify.info(
      i18n.t(ERRORS_KEYS.api.reasons.subscriptionPaymentReceived, { ns: ERRORS_NS }),
      { id: PLAN_REFUSED_TOAST },
    );
    return true;
  }

  /**
   * Never rejects; resolves whether there is nothing left to choose: the plan changed, or it turned
   * out to be paid. It runs from the confirm's button, where a rejection is an unhandled promise
   * and nothing else — no toast, no rollback, no clue.
   */
  async function handlePlanSelect(
    plan: BillingPlan,
    basis: ChoiceBasis,
  ): Promise<boolean> {
    // A second plan cannot be chosen while the first switch is still running;
    // the ref-based guard in `useAppMutation` would silently join it to the
    // first, charging for a plan the user did not press.
    if (pendingPlanId !== null) return false;
    setPendingPlanId(plan.id);
    try {
      await selectPlan.mutateAsync({
        planId: plan.id,
        planName: plan.name,
        billingCycle: canPickCycle ? cycleOf(plan, billingCycle) : billingCycle,
        ...((basis.unpaid || basis.subscriptionId === null) && { nothingPaid: true }),
      });
      setChosenCycle(null);
      return true;
    } catch (error) {
      return await reportNotChanged(error);
    } finally {
      setPendingPlanId(null);
    }
  }

  /** Free is no subscription: moving there ends the paid plan at the end of its period. */
  async function endPaidPlan(subscriptionId: string): Promise<boolean> {
    try {
      await cancelSubscription.mutateAsync(subscriptionId);
      return true;
    } catch {
      return false;
    }
  }

  /** The plan nobody paid goes at once — from the payment form's Cancel, and to Free. */
  async function dropUnpaidPlan(subscriptionId: string): Promise<boolean> {
    try {
      await dropUnpaid.mutateAsync({ subscriptionId, planName });
      setChosenCycle(null);
      return true;
    } catch (error) {
      return await reportNotChanged(error);
    }
  }

  function moveTo(target: BillingPlan, basis: ChoiceBasis): Promise<boolean> {
    const { subscriptionId } = basis;
    if (subscriptionId === null || !isFreePlan(target)) {
      return handlePlanSelect(target, basis);
    }
    return basis.unpaid ? dropUnpaidPlan(subscriptionId) : endPaidPlan(subscriptionId);
  }

  return {
    canPickCycle,
    billingCycle,
    setCycle: setChosenCycle,
    pendingPlanId,
    dropping: dropUnpaid.isPending,
    busy: pendingPlanId !== null || cancelSubscription.isPending || dropUnpaid.isPending,
    moveTo,
    dropUnpaidPlan,
  };
}

/** The plan picker over Settings (null: closed), and the plan whose confirm is open in it. */
interface PlanChoiceOpen {
  basis: ChoiceBasis;
  confirmPlanId: string | null;
}

/** The picker and its confirm, open for as long as what they were opened on stands. */
function usePlanChoice(now: ChoiceBasis) {
  const [choice, setChoice] = useState<PlanChoiceOpen | null>(null);
  const stands =
    choice?.basis.subscriptionId === now.subscriptionId &&
    choice.basis.unpaid === now.unpaid &&
    choice.basis.paymentUnderWay === now.paymentUnderWay;
  // Closed for good, not hidden: a confirm read for an unpaid plan must not come back for a paid one.
  if (choice && !stands) setChoice(null);
  return { choice: stands ? choice : null, setChoice };
}

/**
 * Reads, once, the address Stripe sent the reader back with after a payment, and calls `onPaid`
 * when it says that the payment succeeded.
 *
 * @remarks
 * The address only says where the reader comes from. How the payment went — received, still
 * processing, refused and why — is `useFirstPayment`'s to read from Stripe and clinozy-be. A saved
 * card's return is read, and cleared, by the payment methods card. The params are cleared through
 * the router (not a raw `replaceState`), so its cached location stays in sync and a later
 * navigation cannot bring them back — and the settings hash is kept while doing it (see
 * `stripeReturnCleanupNavigation`).
 */
function useStripeReturn(onPaid: () => void) {
  const navigate = useNavigate();
  // The params stay in the address until the router has cleared them; they are read once.
  const returnReadRef = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: one-time Stripe redirect-return read on mount
  useEffect(() => {
    if (returnReadRef.current) return;
    returnReadRef.current = true;
    const params = readStripeBillingReturnParams();
    if (params.setupIntentClientSecret) return;
    if (!(params.paymentIntentClientSecret || params.redirectStatus)) return;
    void navigate(stripeReturnCleanupNavigation());
    if (params.redirectStatus === 'succeeded') onPaid();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-time redirect-return read
  }, []);
}

/** Whether the plan is paid and works. */
const isPlanOn = ({ status }: BillingSubscription) =>
  status === 'active' || status === 'trialing';

type FirstPaymentControl = ReturnType<typeof useFirstPayment>;

/** The payment step of a chosen plan, while its first bill can still be paid here. */
function FirstPaymentForm({
  subscription,
  payment,
  isCancelling,
  onCancel,
  onComplete,
}: {
  subscription: BillingSubscription | null;
  payment: FirstPaymentControl['payment'];
  isCancelling: boolean;
  onCancel: (subscriptionId: string) => Promise<unknown>;
  onComplete: FirstPaymentControl['settle'];
}) {
  const { t } = useTranslation(SETTINGS_NS);
  if (!subscription || payment.state !== 'form') return null;
  return (
    <SettingsCard
      data-testid="billing-payment-card"
      title={t(BILLING_KEYS.completePaymentTitle)}
      description={t(BILLING_KEYS.completePaymentDescription)}
    >
      {/* Stripe Elements is third-party and mounts an iframe: a throw in
                there must cost the payment card, not the billing panel. */}
      <SectionErrorBoundary
        key={subscription.id}
        title={i18n.t(ERRORS_KEYS.widget.payment, { ns: ERRORS_NS })}
        testId="billing-payment-form-error"
      >
        <StripePaymentForm
          clientSecret={payment.clientSecret}
          intent="payment"
          refusal={payment.refusal}
          isCancelling={isCancelling}
          onCancel={() => void onCancel(subscription.id)}
          onComplete={(outcome) => void onComplete(outcome)}
        />
      </SectionErrorBoundary>
    </SettingsCard>
  );
}

/**
 * Ending the plan, for a clinic that has one. Its own failure domain: a throw here must not take
 * the plan grid and the invoice history with it.
 */
function CancellationCard({
  subscription,
  canManage,
}: {
  subscription: BillingSubscription | null;
  canManage: boolean;
}) {
  if (!subscription) return null;
  return (
    <SectionErrorBoundary
      title={i18n.t(ERRORS_KEYS.widget.cancellation, { ns: ERRORS_NS })}
      testId="billing-cancellation-error"
    >
      <BillingCancellationSection subscription={subscription} canManage={canManage} />
    </SectionErrorBoundary>
  );
}

interface BillingContentProps {
  sub: BillingSubscription | null;
  plans: BillingPlan[];
  /** This member may not read the clinic's plan: it is said, and no plan is called theirs. */
  planHidden?: boolean;
}

/** Whether the reader may move the plan. Nobody moves one they cannot see. */
function useMayManagePlan(planHidden: boolean): boolean {
  const mayManage = useCan({
    permission: 'subscription:manage',
    teamOrganizationOnly: true,
  });
  return mayManage && !planHidden;
}

function BillingContent({ sub, plans, planHidden = false }: BillingContentProps) {
  const { t: tPlan } = useTranslation(BILLING_PLAN_NS);
  const refreshPlan = useRefreshPlan();
  const canManage = useMayManagePlan(planHidden);
  const unpaid = isUnpaidPlan(sub);
  /** The card the plan is charged to is being changed: "Pay now" would still try the old one. */
  const [cardChanging, setCardChanging] = useState(false);

  const sorted = useMemo(() => sortPlansForComparison(plans), [plans]);
  const current = currentPlanOf({
    sorted,
    subscriptionPlanId: sub?.planId ?? null,
    planHidden,
  });
  const planName = current?.name ?? '';

  const stripeEnabled = isStripeEnabled();
  const showBillingExtras = stripeEnabled && Boolean(sub);
  const overdue = isOverdue(sub);
  const cards = useBillingPaymentMethods(showBillingExtras && overdue);

  /** The plan is paid and on: say it, and lift the read-only hold (me/context). */
  function announcePlan(settled: BillingSubscription) {
    refreshPlan().catch(() => undefined);
    if (!isPlanOn(settled)) return;
    const settledPlan = sorted.find((candidate) => candidate.id === settled.planId);
    notify.success(
      tPlan(BILLING_PLAN_KEYS.payment.active, { name: settledPlan?.name ?? planName }),
      { id: PLAN_ACTIVE_TOAST },
    );
  }

  const { payment, settle, retry } = useFirstPayment({
    subscription: sub,
    enabled: stripeEnabled,
    onSettled: announcePlan,
  });
  // Money is in or on its way: nothing about the plan is changed until it lands.
  const paymentUnderWay = payment.state === 'received' || payment.state === 'processing';
  const plan = usePlanMoves({ sub, planName, refreshPlan, settle });
  const canChangePlan = canManage && !paymentUnderWay;
  const dropPlan = canManage && sub ? () => void plan.dropUnpaidPlan(sub.id) : undefined;
  const basis: ChoiceBasis = { subscriptionId: sub?.id ?? null, unpaid, paymentUnderWay };
  const { choice, setChoice } = usePlanChoice(basis);
  const confirmTarget =
    sorted.find((candidate) => candidate.id === choice?.confirmPlanId) ?? null;
  const setConfirmPlanId = (confirmPlanId: string | null) =>
    setChoice((open) => open && { ...open, confirmPlanId });

  useStripeReturn(() => {
    if (sub && !unpaid) announcePlan(sub);
    else refreshPlan().catch(() => undefined);
  });

  /** The confirm's button: the move, then — when it went through — back to Billing. */
  async function confirmPlanChange() {
    if (!(choice && confirmTarget)) return;
    if (await plan.moveTo(confirmTarget, choice.basis)) setChoice(null);
  }

  return (
    <div className="flex flex-col gap-4">
      {/* As Claude's billing page opens: the plan on one line with one button, then its state. */}
      <BillingCurrentPlan
        plans={plans}
        subscription={sub}
        planHidden={planHidden}
        canManage={canChangePlan}
        paymentUnderWay={paymentUnderWay || payment.state === 'checking'}
        onOpenPlans={() => setChoice({ basis, confirmPlanId: null })}
      />
      {unpaid ? (
        <BillingFirstPayment
          state={payment.state}
          planName={planName}
          onRetry={retry}
          onDrop={dropPlan}
          dropping={plan.dropping}
        />
      ) : (
        <BillingSubscriptionNotice
          subscription={sub}
          planName={planName}
          canManage={canManage}
          payingCard={cards.data?.find((card) => card.isDefault) ?? null}
          payHeld={cardChanging}
        />
      )}

      {canManage ? (
        <FirstPaymentForm
          subscription={sub}
          payment={payment}
          isCancelling={plan.dropping}
          onCancel={plan.dropUnpaidPlan}
          onComplete={settle}
        />
      ) : null}

      <BillingPaymentMethods
        enabled={showBillingExtras}
        canManage={canManage}
        overdue={overdue}
        onPayingCardChange={setCardChanging}
      />

      <BillingInvoicesTable enabled={showBillingExtras} />

      <CancellationCard subscription={sub} canManage={canManage} />

      <BillingPlanPicker
        open={choice !== null}
        onClose={() => setChoice(null)}
        plans={plans}
        subscription={sub}
        planHidden={planHidden}
        canManage={canChangePlan}
        billingCycle={plan.billingCycle}
        canChooseAgain={unpaid && DEAD_END_STATES.has(payment.state)}
        // The cycle is chosen only before a subscription is paid (change-plan keeps it then).
        cycleSwitch={
          canChangePlan && plan.canPickCycle ? (
            <BillingCycleSwitch
              value={plan.billingCycle}
              savingsPercent={bestYearlySavingsPercent(plans)}
              onChange={plan.setCycle}
            />
          ) : undefined
        }
        pendingPlanId={plan.pendingPlanId}
        onChoose={setConfirmPlanId}
      />

      <BillingPlanChangeConfirm
        target={confirmTarget}
        current={current}
        sorted={sorted}
        subscription={sub}
        billingCycle={
          plan.canPickCycle && confirmTarget
            ? cycleOf(confirmTarget, plan.billingCycle)
            : plan.billingCycle
        }
        paymentsEnabled={stripeEnabled}
        busy={plan.busy}
        onConfirm={() => void confirmPlanChange()}
        onDismiss={() => setConfirmPlanId(null)}
      />
    </div>
  );
}

/**
 * Account billing — current plan, payment methods, invoices, plan changes, cancellation.
 * Plan changes are gated on subscription:manage for team organizations.
 *
 * Who sees which plan (bug 98): a member with `subscription:read` the clinic's own; a personal
 * workspace, which nobody may read a subscription of, Free; anyone else that it may not be shown.
 */
export function AccountBillingPanel() {
  const { t } = useTranslation(SETTINGS_NS);
  const subscriptionQuery = useSubscription();
  const plansQuery = useBillingPlans();
  const accessResolved = useAccessResolved();
  const mayRead = useCan({ permission: 'subscription:read' });
  const isPersonal = useOrganizationStore((s) => s.organizationType === 'PERSONAL');
  // The permission can be taken away after the page has read it: the server then refuses.
  const refused =
    isHttpError(subscriptionQuery.error) && subscriptionQuery.error.status === 403;

  return (
    <section className="flex flex-col gap-4" data-testid="settings-account-billing">
      <SettingsSectionHeader section="billing" />
      {/*
        Plans on the OUTSIDE, subscription within: the price list needs no permission, so it stays
        for everyone. Without `subscription:read` the subscription is never asked for (the query
        sits at pending + idle), and its absence means Free in a personal workspace only — a TEAM
        role without the permission says nothing about the plan.
      */}
      <QueryBoundary query={plansQuery} errorMessage={t(BILLING_KEYS.plansLoadFailed)}>
        {(plans) => {
          const activePlans = plans.filter((plan) => plan.isActive);
          // Not known yet who this is: neither "Free" nor "not for you" may flash by.
          if (!accessResolved) return <PanelSkeleton testId="billing-access-loading" />;
          if (!mayRead || refused) {
            return (
              <BillingContent sub={null} plans={activePlans} planHidden={!isPersonal} />
            );
          }
          return (
            <QueryBoundary
              query={subscriptionQuery}
              errorMessage={t(BILLING_KEYS.loadFailed)}
            >
              {(sub) => <BillingContent sub={sub} plans={activePlans} />}
            </QueryBoundary>
          );
        }}
      </QueryBoundary>
    </section>
  );
}
