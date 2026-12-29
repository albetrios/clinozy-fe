import type { UseQueryResult } from '@tanstack/react-query';
import { useNavigate, useRouterState, useSearch } from '@tanstack/react-router';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';

import { queryClient, readBeforeSaving } from '@/core/http/queryClient.ts';
import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import { PRODUCT_NAMESPACE } from '@/lib/product-identity.ts';
import { runInTabLock } from '@/lib/tab-lock.ts';
import { ANALYTICS_EVENTS } from '@/shared/analytics/analytics.constants.ts';
import { captureAnalyticsEvent } from '@/shared/analytics/capture.ts';
import { authApi } from '@/shared/api/auth-api.ts';
import { isSafeRedirectPath } from '@/shared/auth/redirect-safety.ts';
import { getAccessToken } from '@/shared/auth/token.ts';
import { PublicCard, PublicCardHeader } from '@/shared/components/PublicFrame/index.ts';
import { QueryBoundary } from '@/shared/components/QueryBoundary/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { SectionErrorBoundary } from '@/shared/components/WidgetErrorBoundary/index.ts';
import { reportError } from '@/shared/errors/errorHandler.ts';
import { isOrganizationMfaRequired } from '@/shared/errors/HttpError.ts';
import { mapFrontendError } from '@/shared/errors/map-frontend-error.ts';
import { FormError } from '@/shared/forms/FormError/index.ts';
import { useDeploymentFlags } from '@/shared/hooks/useDeploymentFlags/index.ts';
import { useHoldUnfinishedWork } from '@/shared/hooks/useHoldUnfinishedWork/index.ts';
import { useMeContext } from '@/shared/hooks/useMeContext/index.ts';
import { useUnsavedChangesGuard } from '@/shared/hooks/useUnsavedChangesGuard/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import { useOnboardingStore } from '@/shared/store/useOnboardingStore/index.ts';
import { useWorkspaceSwitchStore } from '@/shared/store/useWorkspaceSwitchStore/index.ts';
import {
  type MeContext,
  meContextQueryKey,
  type OrganizationSummary,
} from '@/shared/tenancy/me-context.ts';
import {
  fetchMyOrganizationSummaries,
  myOrganizationsQueryKey,
  useMyOrganizationSummaries,
} from '@/shared/tenancy/my-organization-summaries.ts';
import {
  createOrganization,
  updateOrganization,
} from '@/shared/tenancy/my-organizations.ts';
import {
  HOME_LANDING_PERMISSION,
  resolveRootTarget,
} from '@/shared/tenancy/organization-resolver.ts';
import { hydrateSessionContext } from '@/shared/tenancy/session-context.ts';
import { switchToOrganization, switchToPersonal } from '@/shared/tenancy/switch.ts';

import { DoneStep } from './components/DoneStep/index.ts';
import { ProfileStep } from './components/ProfileStep/index.ts';
import { StepIndicator } from './components/StepIndicator/index.ts';
import { WelcomeStep } from './components/WelcomeStep/index.ts';
import { WorkspaceStep } from './components/WorkspaceStep/index.ts';
import { useOnboardingStepMotion } from './hooks/useOnboardingStepMotion/index.ts';
import {
  ONBOARDING_KEYS,
  ONBOARDING_NS,
  ONBOARDING_TEST_IDS,
} from './onboarding.constants.ts';
import type { OnboardingSearch } from './onboarding.search.ts';
import {
  clampStepIndex,
  deriveOnboardingSteps,
  type OnboardingStep,
  shouldCreateOrganizationOnFinish,
  stepAtIndex,
  workspaceNameError,
  workspaceSlugError,
} from './onboarding-flow.ts';

/** Step list used while me/context has not loaded — nothing is rendered from it. */
const EMPTY_STEPS: readonly OnboardingStep[] = [];

/**
 * How long a just-read organization list counts as fresh inside the finish path.
 *
 * Long enough that the stale-created-org effect and `resolveOrganizationForFinish`
 * share one response a moment later; short enough that a list read in an earlier
 * session is never trusted to decide whether the created org still exists.
 */
const ORGANIZATIONS_STALE_MS = 10_000;

/**
 * Read the user's organizations THROUGH the query cache.
 *
 * The finish path reads this list from two places — the stale-created-org
 * effect and `resolveOrganizationForFinish` — and a resumed session once fetched
 * it twice, back to back, with neither response reaching the cache the picker
 * and Settings read (ONB-10). `query()` under {@link myOrganizationsQueryKey}
 * collapses those into one request and leaves the result in the one cache every
 * surface reads, this wizard's own step list included.
 *
 * `staleTime` rather than `ensureQueryData`: this list decides whether a
 * persisted created-org id still exists, and answering that from an arbitrarily
 * old cache entry would drop a real organization and create a duplicate.
 */
function readMyOrganizations(
  staleTime = ORGANIZATIONS_STALE_MS,
): Promise<OrganizationSummary[]> {
  return readBeforeSaving(queryClient, {
    queryKey: myOrganizationsQueryKey,
    queryFn: fetchMyOrganizationSummaries,
    staleTime,
  });
}

function getStepMetaKeys(step: OnboardingStep): {
  title: string;
  description: string;
} {
  switch (step) {
    case 'profile':
      return ONBOARDING_KEYS.steps.profile;
    case 'workspace':
      return ONBOARDING_KEYS.steps.workspace;
    case 'done':
      return ONBOARDING_KEYS.steps.done;
    default:
      return ONBOARDING_KEYS.steps.welcome;
  }
}

/**
 * Persist the collected name + fire the completion event. Best-effort by
 * contract — every failure is swallowed so it can never strand the user on
 * the onboarding screen. First + last name update the user's profile; the
 * event carries nothing the user typed.
 */
async function persistOnboardingResult(input: {
  firstName: string;
  lastName: string;
}): Promise<void> {
  const firstName = input.firstName.trim();
  const lastName = input.lastName.trim();
  const token = getAccessToken();
  if (token && (firstName || lastName)) {
    try {
      await authApi.updateProfile(
        { firstName: firstName || undefined, lastName: lastName || undefined },
        token,
      );
      const user = useAuthStore.getState().user;
      const displayName = [firstName, lastName].filter(Boolean).join(' ');
      if (user && displayName) {
        useAuthStore.getState().setUser({ ...user, name: displayName });
      }
    } catch (error) {
      /*
       * Best-effort by design — a failed profile PATCH must never strand the
       * wizard. Best-effort is not the same as invisible though: the user's name
       * silently failed to save and Today then greeted them by their
       * email prefix, with nothing anywhere to say why (ONB-11).
       *
       * So: reported for us, and said out loud to the user. A warning, not an
       * error — onboarding itself succeeded and the fix is one visit to
       * Settings, which the toast names.
       */
      reportError(error, { scope: 'onboarding.persistProfile' });
      notify.warning(
        i18n.t(ONBOARDING_KEYS.toast.profileSaveFailed, { ns: ONBOARDING_NS }),
        {
          id: 'onboarding-profile-save',
        },
      );
    }
  }

  captureAnalyticsEvent(ANALYTICS_EVENTS.onboardingCompleted);
}

/**
 * One tab at a time finishes the wizard. Each decides from the organizations the person has by
 * then, so the wizard finished in two tabs makes one; and clinozy-be keeps one live access token
 * per session, so two finishes side by side refused each other's requests half way.
 */
const FINISH_LOCK = `${PRODUCT_NAMESPACE}-onboarding:finish`;

/** How long a finish waits for another tab's: a healthy one takes a few seconds. */
const FINISH_LOCK_WAIT_MS = 30_000;

async function resolveOrganizationForFinish(input: {
  /** The person's organizations as the server lists them now. */
  organizations: readonly OrganizationSummary[];
  needsCreate: boolean;
  createdOrganizationId: string | null;
  organizationName: string;
  organizationSlugField: string;
  setCreatedOrganizationId: (id: string | null) => void;
  setCreatedOrganizationSlug: (slug: string | null) => void;
}): Promise<{ organizationId: string | null; renameTo: string | null }> {
  let organizationId = input.createdOrganizationId;
  /** The name typed since an earlier, half-failed finish created the organization. */
  let renameTo: string | null = null;

  if (organizationId) {
    const existing = input.organizations.find((o) => o.id === organizationId);
    if (!existing) {
      organizationId = null;
      input.setCreatedOrganizationId(null);
      input.setCreatedOrganizationSlug(null);
    } else {
      const typedName = input.organizationName.trim();
      if (typedName !== '' && typedName !== existing.name) renameTo = typedName;
    }
  }

  if (input.needsCreate && !organizationId) {
    const org = await createOrganization({
      name:
        input.organizationName.trim() ||
        i18n.t(ONBOARDING_KEYS.defaults.organizationName, { ns: ONBOARDING_NS }),
      slug: input.organizationSlugField.trim() || undefined,
    });
    organizationId = org.id;
    input.setCreatedOrganizationId(org.id);
    input.setCreatedOrganizationSlug(org.slug);
    /*
     * Keep the cache honest about an org WE just created.
     *
     * The existence check above reads the organization list through the cache
     * (ONB-10), and its window can now span this create — a retry after a
     * partial failure would otherwise be told the org does not exist, drop the
     * stored id and create a SECOND workspace. Marking the list stale sends the
     * next read inside that window back to the server, which knows the new org.
     * Not an optimistic append: the cached rows are full summaries, and the
     * created `Organization` has no `type` or timestamps to make one from.
     * `refetchType: 'none'` because nothing needs the list before then, and the
     * finish path invalidates it for real once it is done.
     */
    void queryClient.invalidateQueries({
      queryKey: myOrganizationsQueryKey,
      refetchType: 'none',
    });
  }

  return { organizationId, renameTo };
}

/**
 * Give the organization an earlier finish created the name typed since, once it is the active one
 * (the rename acts on the token's organization). Best-effort: onboarding is already stamped
 * complete, so a failure is said and reported, never a finish error.
 */
async function renameCreatedOrganization(name: string): Promise<void> {
  try {
    await updateOrganization({ name });
    for (const queryKey of [myOrganizationsQueryKey, meContextQueryKey])
      void queryClient.invalidateQueries({ queryKey });
  } catch (error) {
    reportError(error, { scope: 'onboarding.rename' });
    notify.warning(
      i18n.t(ERRORS_KEYS.frontend.organization.updateFailed, { ns: ERRORS_NS }),
      { id: 'onboarding-rename' },
    );
  }
}

async function refreshSessionAfterOnboardingFinish(): Promise<MeContext> {
  return hydrateSessionContext();
}

/**
 * Primitives rather than the `data` object: the caller selects these fields
 * individually so a keystroke elsewhere in the wizard does not re-render the
 * page (ONB-13), and passing the object back would undo that.
 */
function isOnboardingDirty(input: {
  completed: boolean;
  stepIndex: number;
  firstName: string;
  lastName: string;
  organizationName: string;
}): boolean {
  if (input.completed) return false;
  if (input.stepIndex > 0) return true;
  return Boolean(
    input.firstName.trim() || input.lastName.trim() || input.organizationName.trim(),
  );
}

/**
 * Activate the workspace the user just finished onboarding into and return the
 * post-switch context (active org applied). Switching re-mints the token and
 * writes `activeOrganization` into the me/context cache, so the returned context
 * is what the destination resolver should read.
 *
 * When the wizard created nothing, an EXISTING sole team membership outranks
 * the personal fallback: an invited (or pre-provisioned) user finishing the
 * wizard was brought here to join that team — landing them on Personal hides
 * the very workspace they came for. With several teams no single one is the
 * obvious destination, so fall back to personal; the workspace switcher lists
 * them all.
 *
 * Gate the personal switch on the concrete `personalOrganizationId`, not the
 * deployment flag: personal orgs can be *enabled* yet unprovisioned for a user
 * (clinozy-be self-heals this, but the FE stays defensive), in which case
 * `switch-to-personal` would 404 and trap onboarding. No workspace → return
 * `undefined` and let the caller defer to the `/` resolver.
 *
 * A joined clinic whose owner requires 2FA refuses the switch (403 `mfa_required`) to someone who
 * has none. That is no failed finish: the returned context names the clinic all the same, so the
 * wizard lands on its URL, whose route says why it is closed and opens it once 2FA is set up.
 */
async function activateWorkspaceAfterOnboardingFinish(input: {
  organizationId: string | null;
  context: MeContext;
  organizations: readonly OrganizationSummary[];
}): Promise<MeContext | undefined> {
  if (input.organizationId) {
    return switchToOrganization(input.organizationId);
  }
  const activeTeams = input.organizations.filter(
    (o) => o.type === 'TEAM' && o.status === 'ACTIVE',
  );
  const soleTeam = activeTeams.length === 1 ? activeTeams[0] : undefined;
  if (soleTeam) {
    try {
      return await switchToOrganization(soleTeam.id);
    } catch (error) {
      if (!isOrganizationMfaRequired(error)) throw error;
      // The session holds no permission in a clinic it could not enter, and without this one the
      // resolver answers the picker instead of the clinic, whose route explains the 2FA step.
      return {
        ...input.context,
        activeOrganization: soleTeam,
        myPermissions: [HOME_LANDING_PERMISSION],
      };
    }
  }
  if (input.context.personalOrganizationId) {
    return switchToPersonal();
  }
  return undefined;
}

/**
 * Land the user directly on their resolved workspace after onboarding — no hop
 * through the `/` resolver (which would re-fetch me/context and add a second
 * redirect). A safe `?redirect=` deep link (attached by the workspace guards
 * when they bounced the user here) wins over the resolved workspace: it is the
 * page the user originally asked for, and its own guards re-validate
 * membership/status on arrival. Otherwise `resolveRootTarget` is the same
 * decision `/` makes, run on the post-switch context we already hold.
 */
function navigateAfterOnboarding(
  navigate: ReturnType<typeof useNavigate>,
  ctx: MeContext,
  redirectPath?: string,
): Promise<void> {
  if (redirectPath && isSafeRedirectPath(redirectPath)) {
    return navigate({ to: redirectPath, replace: true });
  }
  const target = resolveRootTarget(ctx);
  if (target.to === '/organization/$organizationSlug') {
    return navigate({ to: target.to, params: target.params, replace: true });
  }
  if (target.to === '/organization') {
    return navigate({ to: target.to, replace: true });
  }
  return navigate({ to: '/', replace: true });
}

/**
 * The name to put on the hand-off cover — the workspace the user is about to
 * land in. Prefers what the just-activated context says is active over what the
 * wizard typed, because an invited user who created nothing still lands
 * somewhere and deserves to be told where.
 */
function resolveHandoffWorkspaceName(
  ctx: MeContext | null,
  typedOrganizationName: string,
): string {
  // Not `a || b`: an active organization whose name is blank (or whitespace)
  // should fall through to what the user typed, and `??` would keep the empty
  // string. Spelled out rather than fought with an operator.
  const activeName = ctx?.activeOrganization?.name?.trim();
  if (activeName) return activeName;
  return typedOrganizationName.trim();
}

/** This wizard's own pathname — where a destination guard bounces the user back to. */
const ONBOARDING_PATHNAME = '/onboarding';

/**
 * Release the "already finished" latch once the router has settled back on the
 * wizard.
 *
 * `finishedContextRef` (armed in `OnboardingPage.finish`) makes a repeat click
 * replay the post-finish navigation instead of re-running the writes. That is
 * right for as long as the destination is still resolving — and wrong the moment
 * the destination REFUSES us. When a workspace guard bounces the user back to
 * `/onboarding` (the `completeOnboarding` that answered 200 without sticking,
 * named on the ref) this page is never unmounted, so the latch outlived the
 * navigation it was armed for and every further click replayed a navigation that
 * bounced straight back: the un-finishable wizard again, this time produced by
 * the fix for the duplicate writes.
 *
 * The dependency array is what separates the two cases, and nothing else needs
 * to: an effect re-runs only when its deps CHANGE, and while the post-finish
 * navigation is merely in flight the pathname never leaves `/onboarding`. A
 * second click inside that window therefore still finds the latch armed and
 * still only replays — no duplicate writes. The latch is dropped only after
 * the router has been somewhere else and come back, which is exactly the bounce.
 */
function useReleaseFinishLatchOnReturn(latchRef: RefObject<MeContext | null>): void {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => {
    if (pathname === ONBOARDING_PATHNAME) latchRef.current = null;
  }, [pathname, latchRef]);
}

/**
 * Stand-in for the wizard while `me/context` is loading or failed.
 *
 * A step indicator and a Continue button built from a context we do not have
 * would walk the user through the WRONG flow and let them finish it — so the
 * query state is rendered INSTEAD of the wizard, not alongside it.
 * `QueryBoundary` shows a skeleton while pending and a retry that re-runs the
 * query in place on failure, so a transient blip costs one click.
 */
/**
 * Back + Continue/Finish row. `Finish` is the wizard's checkout — it creates the
 * organization, stamps the profile and marks the account onboarded — so `submitting` keeps
 * it visibly disabled while `finish()` holds the synchronous single-flight guard
 * that actually stops a duplicate write.
 */
function WizardActions(props: {
  isFirstStep: boolean;
  isDoneStep: boolean;
  submitting: boolean;
  canProceed: boolean;
  onBack: () => void;
  onNext: () => void;
  onFinish: () => void;
}) {
  const { t } = useTranslation(ONBOARDING_NS);
  return (
    // The drawer footer's anatomy (`_patterns.md:35`): a hairline, 12px × the
    // drawer's side inset, the outline "Back" and the primary at the end.
    <footer className="flex items-center justify-between gap-2.5 border-t px-(--drawer-pad-x) py-3">
      <Button
        variant="outline"
        onClick={props.onBack}
        disabled={props.isFirstStep || props.submitting}
        data-testid={ONBOARDING_TEST_IDS.back}
      >
        {t(ONBOARDING_KEYS.actions.back)}
      </Button>

      {props.isDoneStep ? (
        <Button
          onClick={props.onFinish}
          isLoading={props.submitting}
          data-testid={ONBOARDING_TEST_IDS.finish}
        >
          {props.submitting
            ? t(ONBOARDING_KEYS.actions.settingUp)
            : t(ONBOARDING_KEYS.actions.enterWorkspace)}
        </Button>
      ) : (
        <Button
          onClick={props.onNext}
          disabled={!props.canProceed}
          data-testid={ONBOARDING_TEST_IDS.next}
        >
          {t(ONBOARDING_KEYS.actions.continue)}
        </Button>
      )}
    </footer>
  );
}

/**
 * Whichever of the wizard's two reads holds it back, for the gate: with me/context in and only
 * the organization list failed, the gate drew an empty card with no way on.
 */
function blockingRead(
  context: UseQueryResult<MeContext>,
  organizations: UseQueryResult<unknown>,
): UseQueryResult<unknown> {
  return context.isPending || context.isError ? context : organizations;
}

function SessionContextGate({ query }: { query: UseQueryResult<unknown> }) {
  const { t } = useTranslation(ONBOARDING_NS);
  return (
    <PublicCard
      width="wizard"
      className="py-2"
      data-testid={ONBOARDING_TEST_IDS.contextGate}
    >
      <QueryBoundary query={query} errorMessage={t(ONBOARDING_KEYS.session.loadError)}>
        {() => null}
      </QueryBoundary>
    </PublicCard>
  );
}

/**
 * `steps` is threaded down rather than re-derived by the children: the summary
 * step needs to know which rows this flow collected, and deriving that a second
 * time from a context the child fetches itself is exactly the hazard ONB-9 is
 * about. The page holds the one derivation, made from a proven-loaded context.
 */
function renderStep(
  step: ReturnType<typeof stepAtIndex>,
  steps: readonly OnboardingStep[],
) {
  switch (step) {
    case 'profile':
      return <ProfileStep />;
    case 'workspace':
      return <WorkspaceStep />;
    case 'done':
      return <DoneStep steps={steps} />;
    default:
      return <WelcomeStep teamSetupIncluded={steps.includes('workspace')} />;
  }
}

/**
 * The hand-off to the user's workspace, with the screen saying so.
 *
 * The writes are done by the time this runs; what is left is the destination's
 * own guard chain (session, org context, permissions) and its data — several
 * hundred milliseconds of network on a good connection, and the router keeps
 * the CURRENT screen up for up to 3s while it runs (IN_APP_PENDING_POLICY).
 * That screen is this wizard. Clearing `submitting` the moment `navigate()`
 * was *called* then put the Continue/Enter button back to its idle label, so
 * the finished wizard sat there looking untouched, a success toast beside it
 * and the URL already reading the destination — indistinguishable from a click
 * that did nothing, and reliably "fixed" by a manual reload (QA-V3-1).
 *
 * Covering it with the same overlay the organization switcher uses says what
 * is actually happening, and awaiting the navigation keeps `submitting` true
 * for the whole hop so the button cannot look idle underneath.
 */
function useWorkspaceHandoff(): (context: MeContext) => Promise<void> {
  const navigate = useNavigate();
  // Deep link the workspace guards carried here (?redirect=…) — consumed at
  // finish so the user lands on the page they originally asked for. The
  // non-strict search is untyped here; validateOnboardingSearch (routeTree)
  // guarantees `redirect` is a string when present.
  const search: OnboardingSearch = useSearch({ strict: false });
  const redirectSearch = search.redirect;
  const beginSwitch = useWorkspaceSwitchStore((s) => s.beginSwitch);
  const endSwitch = useWorkspaceSwitchStore((s) => s.endSwitch);

  return async (context: MeContext) => {
    beginSwitch(
      resolveHandoffWorkspaceName(
        context,
        useOnboardingStore.getState().data.organizationName,
      ),
    );
    try {
      await navigateAfterOnboarding(navigate, context, redirectSearch);
    } finally {
      endSwitch();
    }
  };
}

/**
 * Forgets a persisted created organization the user no longer belongs to.
 *
 * Persisted wizard state can carry a created-org id from a prior session while
 * fresh signup with an empty membership list skips duplicate org creation
 * and navigates to a slug the user no longer belongs to → 404.
 */
function useForgetStaleCreatedOrganization({
  createdOrganizationId,
  setCreatedOrganizationId,
  setCreatedOrganizationSlug,
}: {
  createdOrganizationId: string | null;
  setCreatedOrganizationId: (id: string | null) => void;
  setCreatedOrganizationSlug: (slug: string | null) => void;
}): void {
  useEffect(() => {
    if (!createdOrganizationId) return;
    let cancelled = false;
    readMyOrganizations()
      .then((organizations) => {
        if (cancelled) return;
        if (organizations.some((o) => o.id === createdOrganizationId)) return;
        setCreatedOrganizationId(null);
        setCreatedOrganizationSlug(null);
      })
      .catch(() => {
        /* membership check is best-effort */
      });
    return () => {
      cancelled = true;
    };
  }, [createdOrganizationId, setCreatedOrganizationId, setCreatedOrganizationSlug]);
}

/**
 * The wizard once its context has loaded: the step indicator and the step's
 * title, its body, the finish error and the Back / Continue / Finish actions.
 */
function OnboardingCard({
  clampedIndex,
  effectiveSteps,
  step,
  headerRef,
  stepBodyRef,
  finishError,
  submitting,
  canProceed,
  onStepIndexChange,
  onFinish,
}: {
  clampedIndex: number;
  effectiveSteps: readonly OnboardingStep[];
  step: ReturnType<typeof stepAtIndex>;
  headerRef: RefObject<HTMLDivElement | null>;
  stepBodyRef: RefObject<HTMLDivElement | null>;
  finishError: string | null;
  submitting: boolean;
  canProceed: boolean;
  onStepIndexChange: (index: number) => void;
  onFinish: () => void;
}) {
  const { t } = useTranslation(ONBOARDING_NS);
  const metaKeys = getStepMetaKeys(step);
  return (
    // The 480px card on the signed-out canvas, built like a drawer: the step
    // circles and the step's heading, the body, then the footer with its hairline.
    <PublicCard width="wizard" className="gap-0 p-0">
      <div className="flex flex-col gap-5 px-(--drawer-pad-x) pt-6 pb-5">
        <StepIndicator current={clampedIndex} steps={effectiveSteps} />
        <div ref={headerRef} className="transform-gpu">
          <PublicCardHeader
            title={t(metaKeys.title)}
            description={t(metaKeys.description)}
            titleTestId={ONBOARDING_TEST_IDS.stepTitle}
          />
        </div>
      </div>
      <div className="flex flex-col gap-5 overflow-hidden px-(--drawer-pad-x) pb-6">
        <div
          ref={stepBodyRef}
          className="transform-gpu"
          data-testid={ONBOARDING_TEST_IDS.stepMotion}
        >
          {/*
                  A throw inside one step body must not take the wizard with it:
                  uncontained it escalates to the route boundary, which replaces
                  the whole screen with a generic error page and strands a
                  brand-new user mid-signup. Contained here, the card, the step
                  indicator and Back/Continue survive and the fallback offers a
                  retry in place. Keyed by step so moving on mounts a fresh
                  boundary instead of carrying the error to the next one.
                */}
          <SectionErrorBoundary
            key={step}
            title={t(metaKeys.title)}
            testId={ONBOARDING_TEST_IDS.stepError}
          >
            {renderStep(step, effectiveSteps)}
          </SectionErrorBoundary>
        </div>

        {/*
                  The same FormError banner the auth screens use, rather than a
                  bare paragraph: one error surface across the product, and it
                  carries the icon, the destructive tokens and role="alert"
                  without this page re-deciding any of it.
                */}
        <FormError message={finishError} data-testid={ONBOARDING_TEST_IDS.finishError} />
      </div>

      <WizardActions
        isFirstStep={clampedIndex === 0}
        isDoneStep={step === 'done'}
        submitting={submitting}
        canProceed={canProceed}
        onBack={() => onStepIndexChange(Math.max(clampedIndex - 1, 0))}
        onNext={() =>
          onStepIndexChange(Math.min(clampedIndex + 1, effectiveSteps.length - 1))
        }
        onFinish={onFinish}
      />
    </PublicCard>
  );
}

/**
 * Multi-step, resumable onboarding wizard: Welcome → Your name → Clinic name →
 * Done. Progress is persisted in {@link useOnboardingStore}; the final step
 * creates the organization, marks the account onboarded and navigates to the
 * new organization's home (the `$organizationSlug` guard syncs context,
 * persists, and loads permissions). No invitation is sent from here — inviting
 * is the setup guide's (clinic-setup D4). Step UIs live in `components/`
 * (folder-per-unit).
 */
export function OnboardingPage() {
  const { t } = useTranslation(ONBOARDING_NS);
  /*
   * Slices, not the whole store. `useOnboardingStore()` with no selector
   * subscribes to every field, and `patch` replaces the whole `data` object — so
   * a keystroke in ANY field re-rendered this page, the step indicator and the
   * mounted step, whether or not the page reads that field (ONB-13).
   *
   * Only what the render actually derives from is selected here; the four
   * actions are stable store closures, so the shallow compare on this object is
   * driven purely by the primitives above them. `finish()` reads the full data
   * with `getState()` instead — a submit wants the latest values, not a
   * subscription.
   */
  const {
    stepIndex,
    completed,
    createdOrganizationId,
    firstName,
    lastName,
    organizationName,
    organizationSlug,
    complete,
    setCreatedOrganizationId,
    setCreatedOrganizationSlug,
    setStepIndex,
  } = useOnboardingStore(
    useShallow((s) => ({
      stepIndex: s.stepIndex,
      completed: s.completed,
      createdOrganizationId: s.createdOrganizationId,
      firstName: s.data.firstName,
      lastName: s.data.lastName,
      organizationName: s.data.organizationName,
      organizationSlug: s.data.organizationSlug,
      complete: s.complete,
      setCreatedOrganizationId: s.setCreatedOrganizationId,
      setCreatedOrganizationSlug: s.setCreatedOrganizationSlug,
      setStepIndex: s.setStepIndex,
    })),
  );
  const meContextQuery = useMeContext();
  const meContext = meContextQuery.data;
  /**
   * Nothing in this wizard is safe to render or submit without a LOADED
   * me/context. The step list, the create-an-org decision and the destination
   * are all derived from it, and `useDeploymentFlags` falls back to the
   * permissive `DEFAULT_DEPLOYMENT_FLAGS` when it is missing — so a failed
   * me/context silently produced a `personal-and-team` flow: no workspace step,
   * no organization created, onboarding still stamped complete, and the user
   * dropped on a personal workspace the deployment may not even have.
   *
   * `isError` counts even when a stale `data` is still cached (a background
   * refetch that failed): the wizard would otherwise submit against a context
   * we already know is out of date. Wizard progress lives in localStorage, so
   * gating here costs the user nothing but a retry.
   */
  /*
   * The step list depends on whether the user already has a TEAM organization,
   * which now comes from `GET /users/me/organizations` rather than being embedded
   * in me/context — so the flow cannot be derived until BOTH have landed. Folded
   * into the same gate the context already had, so a slow or failed list shows
   * the existing wait-and-retry screen instead of a silently shorter wizard
   * (the ONB-9 failure this gate exists to prevent).
   */
  const organizationsQuery = useMyOrganizationSummaries();
  const contextReady =
    !(meContextQuery.isPending || meContextQuery.isError) &&
    Boolean(meContext) &&
    !(organizationsQuery.isPending || organizationsQuery.isError);
  /*
   * The same fact as `contextReady`, but as a VALUE the type system can narrow.
   * `deriveOnboardingSteps` and `shouldCreateOrganizationOnFinish` now demand a
   * non-null `MeContext`, so every consumer — this page, and any future one —
   * has to prove it holds a loaded context before it can derive a flow. The gate
   * below is still what the user sees; this is what stops the gate from being
   * quietly dropped (ONB-9).
   */
  const loadedContext = contextReady ? meContext : undefined;
  const deploymentFlags = useDeploymentFlags();
  // Derived ONLY from a loaded context — never from the permissive fallback.
  const effectiveSteps = loadedContext
    ? deriveOnboardingSteps(deploymentFlags, organizationsQuery.data ?? [])
    : EMPTY_STEPS;
  const [submitting, setSubmitting] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);
  const handOffToWorkspace = useWorkspaceHandoff();
  // Synchronous twin of `submitting` — see finish().
  const finishingRef = useRef(false);
  /*
   * The context a SUCCESSFUL finish resolved — doubling as the "this wizard is
   * already done" latch.
   *
   * `finishingRef` only covers the run itself: its `finally` fires the moment
   * `navigateAfterOnboarding` *starts* the navigation, while the destination's
   * guard chain is still awaiting the network. The wizard stays mounted and
   * interactive for that whole stretch, so a second "Enter workspace" click
   * re-ran the ENTIRE finish. Org creation is idempotent (cached append +
   * existence check), but the profile PATCH, `completeOnboarding`, the org
   * switch and the analytics event went out a SECOND time, with a second
   * success toast on top of the one the user had just read.
   *
   * A ref rather than the store's persisted `completed` flag: `completed`
   * outlives the page in localStorage, so gating on it would permanently
   * dead-end a user whose store says done while `requireOnboardingWorkspace`
   * still routes them here (an account reset server-side, or a
   * `completeOnboarding` that answered 200 without sticking) — the un-finishable
   * wizard the rest of this file works to avoid. Scoped to the mount, the latch
   * covers exactly the window the bug lives in and dies with a remount, where
   * finishing again is the correct behaviour.
   *
   * A remount is not the only way that window can end, though: a destination
   * that bounces the user straight back to `/onboarding` leaves this page
   * mounted with the latch still armed and the wizard un-finishable — so the
   * hook below disarms it when the router settles back here.
   */
  const finishedContextRef = useRef<MeContext | null>(null);
  useReleaseFinishLatchOnReturn(finishedContextRef);
  /*
   * `stepIndex` is persisted in localStorage and is NOT re-clamped when the step
   * list shrinks — which happens when the deployment mode changes, or a team org
   * appears between sessions. `stepAtIndex` clamped for the body, but the
   * indicator and the Back/Continue maths were driven off the raw value, so the
   * dots showed every step done with none current, `aria-current="step"`
   * disappeared, and the first Back click was a no-op (ONB-3). One clamp, used
   * everywhere.
   */
  const clampedIndex = clampStepIndex(stepIndex, effectiveSteps);
  const step = stepAtIndex(clampedIndex, effectiveSteps);
  const { cardRef, headerRef, stepBodyRef } = useOnboardingStepMotion(clampedIndex);
  const dirty = isOnboardingDirty({
    completed,
    stepIndex: clampedIndex,
    firstName,
    lastName,
    organizationName,
  });
  useHoldUnfinishedWork(submitting);
  const { guardDialog } = useUnsavedChangesGuard({
    when: dirty && !submitting,
    title: t(ONBOARDING_KEYS.guard.title),
    description: t(ONBOARDING_KEYS.guard.description),
    confirmLabel: t(ONBOARDING_KEYS.guard.discard),
    cancelLabel: t(ONBOARDING_KEYS.guard.stay),
  });

  // Bind persisted wizard progress to the signed-in user as soon as their id
  // is known: a store left behind by a DIFFERENT user on this browser is wiped
  // before any of its data can be reviewed or submitted (the wizard would
  // otherwise PATCH the previous user's name onto this account).
  /*
   * Claimed in the route's beforeLoad, not here. As a passive effect this ran
   * after the first commit, so signing in as a second user on the same browser
   * painted the previous user's name and workspace for a frame before the wipe
   * (ONB-4). The guard already awaits `me/context`, so it can claim the store
   * before a single frame is committed — and it keeps the write out of render,
   * which React does not allow anyway.
   */

  useForgetStaleCreatedOrganization({
    createdOrganizationId,
    setCreatedOrganizationId,
    setCreatedOrganizationSlug,
  });

  /*
   * The name and the slug are checked HERE, against the same schema `createOrganization` uses.
   * Left unvalidated, an uppercase or spaced slug passed Continue and only blew
   * up at Finish, two steps away, as the generic error above (ONB-6).
   */
  const workspaceValid =
    organizationName.trim().length > 0 &&
    workspaceNameError(organizationName) === undefined &&
    workspaceSlugError(organizationSlug) === undefined;

  const canProceed =
    (step !== 'workspace' || workspaceValid) &&
    (step !== 'profile' || firstName.trim().length > 0);

  const finish = async () => {
    // `submitting` only disables the button after React re-renders, so the
    // control stays live for the frame after the first click: a double-click or
    // a bouncing touch target fires this handler twice and the second run
    // creates a second organization and re-runs every write. This ref flips
    // synchronously, so the duplicate gesture is dropped before any request
    // goes out; `disabled={submitting}` remains the visible affordance.
    if (finishingRef.current) return;
    /*
     * Already finished on this mount, and the navigation it started has not been
     * bounced back here (`useReleaseFinishLatchOnReturn`): replay that navigation
     * and run nothing else. Deliberately not a silent no-op — the user is
     * clicking again *because* they are still looking at the wizard while the
     * destination's guards resolve, and a button that does nothing at all is its
     * own bug. The same `replace` navigation is idempotent; re-running the writes
     * above is not. `submitting` is still cleared in the `finally` below, so the
     * button is never left stuck disabled either.
     */
    if (finishedContextRef.current) {
      await handOffToWorkspace(finishedContextRef.current);
      return;
    }
    // The button is disabled without a context, but the guard belongs here too:
    // finish stamps onboarding complete on the backend, which is not reversible
    // from the UI. Never run it against a step list we could not derive — and
    // narrowing on the context itself is what lets the call below take it
    // non-null (ONB-9).
    if (!loadedContext) return;
    finishingRef.current = true;
    setFinishError(null);
    setSubmitting(true);
    // Non-reactive read: a submit wants the latest values, and subscribing to
    // the whole `data` object here is exactly what ONB-13 removed above.
    const data = useOnboardingStore.getState().data;
    const finishInOrder = async () => {
      // Read again, not this tab's list: another tab or device may have made the organization
      // since this one loaded, and then it is opened below instead of a second one (bug 48).
      // An organization this wizard made itself is only looked up, so that read may be shared.
      const organizations = await readMyOrganizations(
        createdOrganizationId === null ? 0 : ORGANIZATIONS_STALE_MS,
      );
      const needsCreate = shouldCreateOrganizationOnFinish(
        deploymentFlags,
        organizations,
      );
      const { organizationId, renameTo } = await resolveOrganizationForFinish({
        organizations,
        needsCreate,
        createdOrganizationId,
        organizationName: data.organizationName,
        organizationSlugField: data.organizationSlug,
        setCreatedOrganizationId,
        setCreatedOrganizationSlug,
      });

      // Awaited so the profile PATCH lands BEFORE the me/context refetch below —
      // unawaited, the refreshed context could still carry firstName: null and
      // Today would greet the user by their email prefix instead of the
      // name they just typed. Still best-effort: every failure inside is
      // swallowed, so awaiting can never strand the wizard.
      await persistOnboardingResult({
        firstName: data.firstName,
        lastName: data.lastName,
      });

      // Stamp onboarding complete on the backend BEFORE re-reading me/context, so
      // the refreshed context (and every later `/` resolve + workspace guard)
      // reports onboarding done and routes to the workspace instead of looping
      // back here. Awaited on purpose: a failure surfaces as the finish error and
      // keeps the user on the wizard to retry, rather than a silent redirect loop.
      const accessToken = getAccessToken();
      if (accessToken) await authApi.completeOnboarding(accessToken);

      /*
       * The organization list has a 5-minute staleTime, so without this the org
       * picker, the switcher and Settings → Organization served a cached list from
       * before the workspace existed — for five minutes after creating it (ONB-7).
       * The create dialog does the same. Marked stale, not refetched: the screens
       * that read it refetch as they mount, and this wizard is about to leave —
       * activation below reads the list itself.
       */
      await queryClient.invalidateQueries({
        queryKey: myOrganizationsQueryKey,
        refetchType: 'none',
      });

      const refreshedContext = await refreshSessionAfterOnboardingFinish();
      const activatedContext = await activateWorkspaceAfterOnboardingFinish({
        organizationId,
        context: refreshedContext,
        // FRESH, not the cached list: onboarding may have just created the very
        // organization we are about to activate, so a cached read would miss it.
        organizations: await fetchMyOrganizationSummaries(),
      });
      if (renameTo !== null) await renameCreatedOrganization(renameTo);
      return activatedContext ?? refreshedContext;
    };
    try {
      const context = await runInTabLock(FINISH_LOCK, finishInOrder, {
        waitMs: FINISH_LOCK_WAIT_MS,
      });

      complete();
      notify.success(i18n.t(ONBOARDING_KEYS.toast.finishSuccess, { ns: ONBOARDING_NS }));
      // Armed BEFORE control passes to the router: every write above has
      // landed, so from this point a repeat click must navigate, not re-submit.
      finishedContextRef.current = context;
      await handOffToWorkspace(context);
    } catch (error) {
      /*
       * The error object used to be discarded entirely: a generic toast that
       * named no reason and no field, on a page that looked unchanged, and a
       * fresh duplicate toast on every retry (ONB-5). The mapped message now
       * stays on screen next to the button that failed, the raw error reaches
       * the logs, and a stable toast id replaces rather than stacks.
       */
      // Only the wait for another tab's finish times out by itself: the connection is fine.
      const message =
        (error as Error | undefined)?.name === 'TimeoutError'
          ? i18n.t(ERRORS_KEYS.api.fallback, { ns: ERRORS_NS })
          : mapFrontendError(error);
      reportError(error, { scope: 'onboarding.finish' });
      setFinishError(message);
      notify.error(message, { id: 'onboarding-finish' });
    } finally {
      finishingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <>
      {guardDialog}
      {/* No page-level background or height here. This island renders inside
          PublicLayout, whose canvas paints the surface across a `min-h-dvh`
          viewport and centres this column on it — a backdrop set here only ever
          drew a band down the middle of the page (`bg-muted/30` did), and a
          `min-h-screen` of its own stacked a second viewport under the header.
          The layout owns the surface; the card brings its own 480px width. */}
      <div
        className="flex w-full flex-col items-center"
        data-testid={ONBOARDING_TEST_IDS.page}
      >
        <div ref={cardRef} className="flex w-full transform-gpu justify-center">
          {contextReady ? (
            <OnboardingCard
              clampedIndex={clampedIndex}
              effectiveSteps={effectiveSteps}
              step={step}
              headerRef={headerRef}
              stepBodyRef={stepBodyRef}
              finishError={finishError}
              submitting={submitting}
              canProceed={canProceed}
              onStepIndexChange={setStepIndex}
              onFinish={finish}
            />
          ) : (
            <SessionContextGate
              query={blockingRead(meContextQuery, organizationsQuery)}
            />
          )}
        </div>
      </div>
    </>
  );
}
