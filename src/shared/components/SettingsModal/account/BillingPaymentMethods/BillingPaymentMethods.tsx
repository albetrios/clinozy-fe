import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { TFunction } from 'i18next';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  readStripeBillingReturnParams,
  stripeReturnCleanupNavigation,
} from '@/lib/billing/stripe-return.ts';
import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import * as billingApi from '@/shared/api/billing-api.ts';
import type { BillingPaymentMethod } from '@/shared/api/billing-contracts.ts';
import { billingQueryKeys } from '@/shared/api/billing-query-keys.ts';
import { isStripeEnabled } from '@/shared/billing/stripe-config.ts';
import { TonePill } from '@/shared/components/Cells/TonePill/index.ts';
import { ConfirmDialog } from '@/shared/components/ConfirmDialog/index.ts';
import { EmptyState } from '@/shared/components/EmptyState/index.ts';
import { QueryBoundary } from '@/shared/components/QueryBoundary/index.ts';
import {
  SettingsCard,
  SettingsList,
  SettingsListRow,
  SettingsRowTile,
} from '@/shared/components/SettingsCard/index.ts';
import {
  SETTINGS_KEYS,
  SETTINGS_NS,
} from '@/shared/components/SettingsModal/settings.constants.ts';
import { StripePaymentForm } from '@/shared/components/StripePaymentForm/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { SectionErrorBoundary } from '@/shared/components/WidgetErrorBoundary/index.ts';
import { notifyError } from '@/shared/errors/errorHandler.ts';
import {
  useBillingPaymentMethods,
  useMakeDefaultPaymentMethod,
  useRemovePaymentMethod,
} from '@/shared/hooks/useBillingPaymentMethods/index.ts';
import { CreditCard } from '@/shared/icons/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

/** One toast id for the add-card button — a retry replaces, never stacks. */
const ADD_METHOD_TOAST = 'billing-add-payment-method';

const METHOD_KEYS = SETTINGS_KEYS.panels.billing.paymentMethods;

function formatCardLabel(method: BillingPaymentMethod, t: TFunction) {
  const brand = method.brand ? method.brand.toUpperCase() : t(METHOD_KEYS.cardFallback);
  return `${brand} ···· ${method.last4}`;
}

/** What a billing manager may do with one card; `null` for a reader of the list. */
interface PaymentMethodActions {
  busy: boolean;
  onMakeDefault: () => void;
  onRemove: () => void;
}

/**
 * One saved card as a list row: its tile, "VISA ···· 4242", when it expires, and — for a billing
 * manager — "Make default" and "Remove" on every card but the default one: the plan is charged to
 * that card, so clinozy-be keeps it until another takes its place.
 */
function PaymentMethodRow({
  method,
  actions,
}: {
  method: BillingPaymentMethod;
  actions: PaymentMethodActions | null;
}) {
  const { t } = useTranslation(SETTINGS_NS);
  const card = formatCardLabel(method, t);
  return (
    <SettingsListRow
      className="flex-wrap"
      data-testid={`billing-payment-method-${method.id}`}
    >
      <SettingsRowTile icon={CreditCard} tone="peach" />
      <div className="min-w-32 flex-1">
        <p dir="ltr" className="text-body truncate [text-align:match-parent] font-medium">
          {card}
        </p>
        <p className="text-muted-foreground text-caption">
          {t(METHOD_KEYS.expires, { month: method.expMonth, year: method.expYear })}
        </p>
      </div>
      {method.isDefault ? (
        <TonePill tone="neutral" size="sm">
          {t(METHOD_KEYS.defaultBadge)}
        </TonePill>
      ) : null}
      {actions && !method.isDefault ? (
        <div className="flex shrink-0 gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={actions.busy}
            onClick={actions.onMakeDefault}
            aria-label={`${t(METHOD_KEYS.makeDefault)}: ${card}`}
            data-testid={`billing-make-default-${method.id}`}
          >
            {t(METHOD_KEYS.makeDefault)}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={actions.busy}
            onClick={actions.onRemove}
            aria-label={`${t(METHOD_KEYS.remove)}: ${card}`}
            data-testid={`billing-remove-card-${method.id}`}
          >
            {t(METHOD_KEYS.remove)}
          </Button>
        </div>
      ) : null}
    </SettingsListRow>
  );
}

interface BillingPaymentMethodsProps {
  enabled?: boolean;
  canManage?: boolean;
}

/** Saved cards for the workspace billing customer. */
export function BillingPaymentMethods({
  enabled = true,
  canManage = false,
}: BillingPaymentMethodsProps) {
  const { t } = useTranslation(SETTINGS_NS);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const orgId = useOrganizationStore((s) => s.organizationId);
  const query = useBillingPaymentMethods(enabled && isStripeEnabled());
  const [setupSecret, setSetupSecret] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  // Synchronous twin of `isAdding` — see handleAddPaymentMethod.
  const isAddingRef = useRef(false);
  const { mutateAsync: makeDefaultCard, isPending: isMakingDefault } =
    useMakeDefaultPaymentMethod();
  const removeCard = useRemovePaymentMethod();
  /** The card whose removal is being confirmed (null: none). */
  const [removing, setRemoving] = useState<BillingPaymentMethod | null>(null);
  /**
   * The setup request outlives this card when the user closes Settings
   * mid-flight. Its result must not be written into a component that is gone —
   * the toast still fires, because the failure is the user's news either way.
   */
  const isMountedRef = useRef(true);

  useEffect(() => {
    // Set on every run, not just the first: React re-runs mount effects (Strict
    // Mode does it immediately), and a cleanup that only ever flips this to
    // false would leave the card permanently "unmounted" to itself.
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const makeDefault = useCallback(
    async (method: BillingPaymentMethod) => {
      try {
        await makeDefaultCard(method.id);
        notify.success(t(METHOD_KEYS.madeDefault, { card: formatCardLabel(method, t) }));
      } catch {
        // `useAppMutation` already said why.
      }
    },
    [makeDefaultCard, t],
  );

  /**
   * Reads the cards again after one was added. Stripe never makes an added card the default by
   * itself, so with no default the plan has nothing to charge: the added card takes the place.
   */
  const takeInAddedCard = useCallback(async () => {
    const queryKey = billingQueryKeys.paymentMethods(orgId);
    const known = queryClient.getQueryData<BillingPaymentMethod[]>(queryKey);
    try {
      await queryClient.invalidateQueries({ queryKey });
      // The card list on this page is read again by the line above, so the cache holds the answer.
      const cards = queryClient.getQueryData<BillingPaymentMethod[]>(queryKey) ?? [];
      if (cards.some((card) => card.isDefault)) return;
      // Back from Stripe's own page the list before is not known: only a sole card is then sure to
      // be the added one, and with more the reader picks with "Make default".
      const candidates = known
        ? cards.filter((card) => !known.some((before) => before.id === card.id))
        : cards;
      const [added] = candidates;
      if (added && candidates.length === 1) await makeDefault(added);
    } catch {
      /* best effort — the list refetches on next focus */
    }
  }, [makeDefault, orgId, queryClient]);

  useEffect(() => {
    const { setupIntentClientSecret, redirectStatus } = readStripeBillingReturnParams();
    if (setupIntentClientSecret && redirectStatus === 'succeeded') {
      // Clear the return params through the router so its cached location stays
      // in sync (a raw replaceState would desync it) — keeping the settings hash,
      // or the modal this card lives in closes (`stripeReturnCleanupNavigation`).
      void navigate(stripeReturnCleanupNavigation());
      if (canManage) void takeInAddedCard();
    } else if (setupIntentClientSecret) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time sync from Stripe redirect params
      setSetupSecret(setupIntentClientSecret);
    }
  }, [navigate, canManage, takeInAddedCard]);

  async function handleAddPaymentMethod() {
    // `isAdding` only disables the button after React re-renders, so a second
    // click in the same frame would open a second Stripe setup intent. This ref
    // flips synchronously, so the duplicate is dropped before the request.
    if (isAddingRef.current) return;
    isAddingRef.current = true;
    setIsAdding(true);
    try {
      const setup = await billingApi.createPaymentMethodSetup();
      if (!setup.clientSecret) {
        // A 200 with no secret is still "no form to fill in".
        notify.error(i18n.t(ERRORS_KEYS.api.unexpected, { ns: ERRORS_NS }), {
          id: ADD_METHOD_TOAST,
        });
      } else if (isMountedRef.current) {
        setSetupSecret(setup.clientSecret);
      }
    } catch (error) {
      // Was a bare try/finally: the button simply re-enabled, so a failed setup
      // looked exactly like a click that did nothing (SET-17).
      notifyError(error, { id: ADD_METHOD_TOAST });
    } finally {
      isAddingRef.current = false;
      if (isMountedRef.current) setIsAdding(false);
    }
  }

  // Hide the whole card when there is no subscription, or Stripe is off. The
  // guard is about the card, not about the query: QueryBoundary tells a disabled
  // query apart from a loading one by itself now (X-5).
  if (!(enabled && isStripeEnabled())) {
    return null;
  }

  return (
    <SettingsCard
      data-testid="billing-payment-methods-card"
      title={t(METHOD_KEYS.title)}
      description={t(METHOD_KEYS.description)}
      action={
        canManage && !setupSecret ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isAdding}
            onClick={() => void handleAddPaymentMethod()}
            data-testid="billing-add-payment-method"
          >
            {isAdding ? t(METHOD_KEYS.adding) : t(METHOD_KEYS.add)}
          </Button>
        ) : undefined
      }
    >
      {setupSecret ? (
        // Stripe Elements is third-party and mounts an iframe: a throw in
        // there costs the card form, not the whole billing panel.
        <SectionErrorBoundary
          title={i18n.t(ERRORS_KEYS.widget.payment, { ns: ERRORS_NS })}
          testId="billing-payment-form-error"
        >
          <StripePaymentForm
            clientSecret={setupSecret}
            intent="setup"
            onCancel={() => setSetupSecret(null)}
            onComplete={() => {
              setSetupSecret(null);
              void takeInAddedCard();
            }}
          />
        </SectionErrorBoundary>
      ) : (
        <QueryBoundary query={query} errorMessage={t(METHOD_KEYS.loadFailed)}>
          {(methods) =>
            methods.length > 0 ? (
              <SettingsList data-testid="billing-payment-methods-list">
                {methods.map((method) => (
                  <PaymentMethodRow
                    key={method.id}
                    method={method}
                    actions={
                      canManage
                        ? {
                            busy: isMakingDefault || removeCard.isPending,
                            onMakeDefault: () => void makeDefault(method),
                            onRemove: () => setRemoving(method),
                          }
                        : null
                    }
                  />
                ))}
              </SettingsList>
            ) : (
              <EmptyState
                variant="compact"
                tone="peach"
                icon={<CreditCard />}
                title={t(METHOD_KEYS.empty)}
                testId="billing-payment-methods-empty"
                className="py-4"
              />
            )
          }
        </QueryBoundary>
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title={
          removing
            ? t(METHOD_KEYS.removeTitle, { card: formatCardLabel(removing, t) })
            : t(METHOD_KEYS.remove)
        }
        description={t(METHOD_KEYS.removeBody)}
        confirmLabel={t(METHOD_KEYS.remove)}
        destructive
        onConfirm={async () => {
          if (!removing) return;
          await removeCard.mutateAsync(removing.id);
          notify.success(t(METHOD_KEYS.removed, { card: formatCardLabel(removing, t) }));
        }}
        testIds={{
          dialog: 'billing-remove-card-dialog',
          accept: 'billing-remove-card-confirm',
        }}
      />
    </SettingsCard>
  );
}
