import { notFound, redirect } from '@tanstack/react-router';

import { platformConfig } from '@/core/config/env.ts';
import { queryClient } from '@/core/http/queryClient.ts';
import { organizationHome, organizationPicker } from '@/lib/routes/index.ts';
import { parseOrganizationSlugParam } from '@/lib/routes/params.ts';
import { getAccessToken, organizationClaimOf } from '@/shared/auth/token.ts';
import { AppError } from '@/shared/errors/AppError.ts';
import { FRONTEND_ERROR_CODES } from '@/shared/errors/frontend-error-codes.ts';
import { isHttpError, isOrganizationMfaRequired } from '@/shared/errors/HttpError.ts';
import { useOnboardingStore } from '@/shared/store/useOnboardingStore/index.ts';
import {
  toOrganizationStatus,
  useOrganizationStore,
} from '@/shared/store/useOrganizationStore/index.ts';
import { mergeDeploymentFlags } from '@/shared/tenancy/deployment-mode.ts';
import {
  type MeContext,
  meContextQueryKey,
  needsOnboarding,
} from '@/shared/tenancy/me-context.ts';
import type { Organization } from '@/shared/tenancy/my-organizations.ts';
import { syncOrganizationFromRoute } from '@/shared/tenancy/organization-context.ts';
import {
  ensurePermissionsFor,
  findMembershipBySlug,
  isMembershipSuspended,
} from '@/shared/tenancy/organization-membership.ts';
import type { RootTarget } from '@/shared/tenancy/organization-resolver.ts';
import {
  countLandingInvitations,
  resolveRootTargetWithInvitations,
  workspaceRedirectForTeamEntry,
} from '@/shared/tenancy/organization-resolver.ts';
import { ensureSessionContext } from '@/shared/tenancy/session-context.ts';
import { switchInFlightTo, switchToOrganization } from '@/shared/tenancy/switch.ts';

function throwWorkspaceRedirect(target: RootTarget, redirectFrom?: string): never {
  if (target.to === '/onboarding') {
    // Carry the originally requested deep link through the wizard so finishing
    // onboarding can return the user there instead of dropping the destination.
    throw redirect({
      to: '/onboarding',
      search: redirectFrom ? { redirect: redirectFrom } : undefined,
    });
  }
  if (target.to === '/organization') throw redirect(organizationPicker());
  throw redirect({ to: target.to, params: target.params });
}

/**
 * Organization-scoped route guards — composable `beforeLoad` functions
 * (never wrapper components: those render before redirecting).
 *
 * Chain for `/organization/$organizationSlug/*` (GUARDS.OVERVIEW.md):
 *   requireAuth (core/rbac/guards) → requireOrganizationContext →
 *   requireActiveOrganization → requirePermission (core/rbac/guards, from the
 *   page manifest) → L6b module via `gatewayFromManifest(manifest).module`.
 *   Resource scope (does pat_x belong to org_y?) is NOT a guard — the route
 *   loader's fetch is the check, with API 404/403 mapped to NotFound/Unauthorized.
 *
 * These live in `app/` (not `core/`) because they compose `shared/tenancy`,
 * which the core kernel must not import. Frontend guards are UX only — the
 * backend re-checks everything.
 */

/**
 * Validate the `$organizationSlug` param, confirm membership, and sync the
 * derived store from the URL. Unknown organization or non-member → 404
 * (existence is never leaked to non-members); a refused switch into a clinic the
 * person's own list marks suspended → the `ORGANIZATION_SUSPENDED` error the shell
 * renders as its suspended page. The human-readable slug resolves to the canonical
 * org here; everything downstream keys off the immutable id.
 */
export async function requireOrganizationContext(
  rawOrganizationSlug: string,
): Promise<Organization> {
  const slug = parseOrganizationSlugParam(rawOrganizationSlug);
  if (!slug) throw notFound();

  const organization = await findMembershipBySlug(slug);
  if (!organization) throw notFound();

  // Switch-on-navigation: when the URL targets a different org than the active
  // one, switch the active-org context (me/context cache + access token) so the
  // switcher, the rooms, and RBAC all reflect the org in the URL.
  //
  // The switch comes FIRST and the store after. Every organization-scoped query
  // key takes its organization from the store, so writing the new clinic there
  // while the token still carried the old one made the mounted screens fetch
  // the new clinic's keys with the old clinic's token — and cache the old
  // clinic's patients under the new clinic's name. Until the switch lands the
  // store keeps naming the clinic the token carries; a refused switch never
  // moves it at all.
  if (needsSwitch(organization.id)) {
    await switchOrNotFound(organization);
    // A newer switch (a later navigation, the switcher) superseded this one, so
    // the token is not this clinic's: never let the store say it is.
    if (!tokenCarries(organization.id)) throw notFound();
  }
  syncOrganizationFromRoute(
    organization.id,
    organization.slug,
    currentStatusOf(organization),
  );
  await ensurePermissionsFor(organization.id);
  return organization;
}

/**
 * The URL organization's status from me/context when it names that organization — the switch
 * just answered it, or it is already the token's — and from the cached list only otherwise.
 *
 * @remarks
 * The list is served from cache for the whole session (`staleTime: 'static'`), so a clinic
 * suspended since it was fetched still reads active there. Written over the status the switch had
 * just stored, it let a suspended clinic's owner past the status guard and onto the no-access page.
 */
function currentStatusOf(organization: Organization): Organization['status'] {
  const active =
    queryClient.getQueryData<MeContext>(meContextQueryKey)?.activeOrganization;
  return active?.id === organization.id
    ? toOrganizationStatus(active.status)
    : organization.status;
}

/**
 * Whether the URL's organization needs a switch: me/context (the token's
 * organization) names another one, or a switch to another one is still in
 * flight — me/context moves only once it lands, so a navigation back to the
 * workspace being left would otherwise skip the switch and the late answer would
 * leave the token on a clinic the URL no longer shows.
 */
function needsSwitch(organizationId: string): boolean {
  const activeId =
    queryClient.getQueryData<MeContext>(meContextQueryKey)?.activeOrganization?.id;
  const inFlightTo = switchInFlightTo();
  return (
    activeId !== organizationId || (inFlightTo !== null && inFlightTo !== organizationId)
  );
}

/** Whether the access token carries `organizationId` (its signed `org` claim). */
function tokenCarries(organizationId: string): boolean {
  const token = getAccessToken();
  return token !== null && organizationClaimOf(token) === organizationId;
}

/**
 * Switch to the URL's organization, answering a membership refusal with the
 * same 404 a non-member slug gets — or, for a clinic the person's own list marks
 * suspended, with the suspended page.
 *
 * The slug resolved from a CACHED membership list, so a membership revoked
 * since that list was fetched still passes it — and clinozy-be then refuses the
 * switch with a 403. Re-thrown as-is, that 403 rendered an error page naming a
 * clinic the user no longer belongs to, and the stale list kept offering it in
 * the switcher. Instead: fetch the list afresh (it replaces the stale one) and
 * 404. The store stays on the organization the token still carries — the guard
 * writes it only once a switch lands. A 403 with reason `mfa_required` is not a
 * refusal of membership and keeps propagating, as does any other failure: the
 * route's error boundary answers it with the set-up-2FA screen.
 *
 * clinozy-be refuses a member's switch into a suspended clinic (SUSPENDED, or
 * ARCHIVED, which it closes alike) with the same reason-less 403 — the
 * membership is real, the clinic is closed. When the fresh list marks it so
 * (`toOrganizationStatus`), the refusal is the `ORGANIZATION_SUSPENDED` error,
 * which the organization shell renders as the suspended page. The cached list
 * cannot decide it: a clinic suspended since it was fetched still reads active
 * there.
 */
async function switchOrNotFound(organization: Organization): Promise<void> {
  try {
    await switchToOrganization(organization.id);
  } catch (error) {
    const membershipRefused =
      isHttpError(error) && error.status === 403 && !isOrganizationMfaRequired(error);
    if (!membershipRefused) throw error;
    if (await isMembershipSuspended(organization.id)) {
      throw new AppError(
        'Organization suspended',
        403,
        FRONTEND_ERROR_CODES.ORGANIZATION_SUSPENDED,
      );
    }
    throw notFound();
  }
}

/**
 * Block suspended / lapsed organizations. Runs on every org-scoped child
 * EXCEPT `suspended/` itself (the blocked state must render without
 * redirect-looping), and BEFORE the leaf's permission gateway — a suspended clinic's
 * owner keeps only `organization:read`/`update`, so a permission check first
 * would answer them with the no-access page. Mock-mode organizations are always
 * active.
 */
export function requireActiveOrganization(organizationSlug: string): void {
  const store = useOrganizationStore.getState();
  // Guard: requireOrganizationContext must have run first (it syncs slug+status
  // from the resolved org). Fail closed when status cannot be verified for the
  // URL org — never assume "active" during slug mismatch (FE-52).
  if (store.organizationSlug !== organizationSlug) {
    throw notFound();
  }
  const status = store.organizationStatus ?? 'active';
  if (status !== 'active') {
    throw redirect({
      to: '/organization/$organizationSlug/suspended',
      params: { organizationSlug },
    });
  }
}

/**
 * The mirror of {@link requireActiveOrganization}, and the ONLY status guard on
 * `suspended/`: send an organization that is not suspended back to its home.
 *
 * `suspended/` sits outside `requireOrgStatus` so a blocked organization can
 * render its blocked state without redirect-looping. That left the route with
 * no status guard in EITHER direction, so typing the URL told the owner of a
 * demonstrably active organization that it was suspended — while every room
 * one click away treated it as Active. A screen that contradicts the rest of
 * the app is worse than a missing screen.
 *
 * The two guards partition the status space, so no organization can satisfy
 * both and the pair cannot loop: active goes to the org home (whose rooms and
 * empty state `requireOrgStatus` passes), anything else goes to `suspended`
 * (where this passes it). The unknown-status default matches its twin —
 * `active` — so a status that never resolved lands on the home rather than on
 * a blocked screen it cannot justify.
 */
export function requireSuspendedOrganization(organizationSlug: string): void {
  const store = useOrganizationStore.getState();
  // Same fail-closed slug check as its twin: without a synced context the
  // status belongs to some other organization (FE-52).
  if (store.organizationSlug !== organizationSlug) {
    throw notFound();
  }
  const status = store.organizationStatus ?? 'active';
  if (status === 'active') {
    throw redirect(organizationHome(organizationSlug));
  }
}

/**
 * Effective deployment flags for the guards — env overrides win over the store's
 * (possibly still-default) flags, mirroring `useDeploymentFlags` and the
 * `me-context` parse. Lets the early (pre-network) deployment gate restrict an
 * env-configured personal-only / team-only deployment instead of passing on the
 * permissive `DEFAULT_DEPLOYMENT_FLAGS` before `me/context` hydrates the store.
 */
function effectiveDeploymentFlags() {
  return mergeDeploymentFlags(
    useOrganizationStore.getState().deploymentFlags,
    platformConfig.deploymentOverrides,
  );
}

/**
 * Personal-only deployments have no team slug space — and so no clinic: send
 * them to the organization picker, where `/` lands them too.
 */
export function requireTeamOrganizationsDeployment(): void {
  if (!effectiveDeploymentFlags().teamOrganizations) {
    throw redirect(organizationPicker());
  }
}

/**
 * Block `/onboarding` unless the user just signed up via unified auth (`/login`), or when
 * the session already has a provisioned workspace — symmetric to workspace guards.
 */
export async function requireOnboardingWorkspace(): Promise<void> {
  const ctx = await ensureSessionContext();
  // Bind the persisted wizard to the signed-in user BEFORE the page renders. A
  // store left behind by a DIFFERENT user on this browser is wiped here, so its
  // data can never reach the DOM — doing it from an effect painted the previous
  // user's name and workspace for a frame first (ONB-4). `claimForUser` is a
  // no-op once the store already belongs to this user.
  useOnboardingStore.getState().claimForUser(ctx.user.id);
  // With invitations and no clinic, the picker lists them first (D84) — not the wizard.
  const target = await resolveRootTargetWithInvitations(ctx);
  if (target.to !== '/onboarding') throwWorkspaceRedirect(target);
}

/**
 * Block the team slug space and the picker until the workspace is provisioned —
 * a user who still needs onboarding goes there first. `redirectFrom` (the
 * guarded location) rides along on the onboarding redirect so the wizard can
 * return the user to the deep link they asked for.
 */
export async function requireProvisionedTeamWorkspace(options?: {
  redirectFrom?: string;
}): Promise<void> {
  const ctx = await ensureSessionContext();
  // Only an onboarding redirect is decided here, so the invitations are read only for someone
  // who still needs onboarding: invited with no clinic, they stay on the picker (D84).
  const pendingInvitations = needsOnboarding(ctx)
    ? await countLandingInvitations(ctx)
    : 0;
  const redirectTarget = workspaceRedirectForTeamEntry(ctx, { pendingInvitations });
  if (redirectTarget) throwWorkspaceRedirect(redirectTarget, options?.redirectFrom);
}
