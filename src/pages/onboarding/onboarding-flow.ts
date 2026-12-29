import {
  ONBOARDING_STEPS,
  type OnboardingStep,
} from '@/shared/store/useOnboardingStore/index.ts';
import {
  type DeploymentFlags,
  resolveDeploymentMode,
} from '@/shared/tenancy/deployment-mode.ts';
import type { OrganizationType } from '@/shared/tenancy/me-context.ts';
import { createOrganizationSchema } from '@/shared/tenancy/my-organizations.ts';

export type { OnboardingStep };

function hasTeamOrganization(
  organizations: readonly { type: OrganizationType }[],
): boolean {
  return organizations.some((o) => o.type === 'TEAM');
}

/**
 * Steps shown for this deployment mode + current org inventory: Welcome → Your
 * name → (Clinic name) → Done — four at most. Nothing is asked about the team
 * here and no invitation is sent: inviting is the setup guide's, with real roles
 * and the main branch (clinic-setup D4).
 *
 * `ctx` is deliberately NOT nullable. The step list, the create-an-org decision
 * and the finish destination are all derived from it, and `useDeploymentFlags`
 * falls back to the permissive `DEFAULT_DEPLOYMENT_FLAGS` when me/context is
 * missing — so an absent context silently produced a DIFFERENT, shorter flow
 * that the user could still complete. A runtime gate in the page prevented that,
 * but nothing stopped the next caller from skipping the gate (ONB-9). Requiring
 * a loaded context here makes that a compile error instead of a latent bug.
 */
export function deriveOnboardingSteps(
  flags: DeploymentFlags,
  organizations: readonly { type: OrganizationType }[],
): readonly OnboardingStep[] {
  const mode = resolveDeploymentMode(flags);
  const steps: OnboardingStep[] = ['welcome', 'profile'];

  // Team-only: the wizard names and creates the person's first clinic — unless they already
  // belong to one (they accepted an invitation, D84), when it is only their name.
  if (mode === 'team-only' && !hasTeamOrganization(organizations)) {
    steps.push('workspace');
  }

  steps.push('done');
  return steps;
}

/**
 * Whether the finish step should create a team org via API — in team-only mode,
 * only for someone who belongs to no clinic yet.
 *
 * Takes the loaded context for the same reason {@link deriveOnboardingSteps}
 * does — this decision is only meaningful against a context we actually have,
 * and the type is what enforces it (ONB-9).
 */
export function shouldCreateOrganizationOnFinish(
  flags: DeploymentFlags,
  organizations: readonly { type: OrganizationType }[],
): boolean {
  const mode = resolveDeploymentMode(flags);
  if (mode === 'personal-only') return false;
  // An invited person who joined a clinic never gets a second, empty one (D84).
  if (mode === 'team-only') return !hasTeamOrganization(organizations);
  // Both: personal workspace is auto-provisioned on signup; team orgs are created
  // later from the organization switcher.
  return false;
}

export function clampStepIndex(index: number, steps: readonly OnboardingStep[]): number {
  return Math.min(Math.max(index, 0), Math.max(steps.length - 1, 0));
}

export function stepAtIndex(
  index: number,
  steps: readonly OnboardingStep[],
): OnboardingStep {
  const clamped = clampStepIndex(index, steps);
  return steps[clamped] ?? ONBOARDING_STEPS[0] ?? 'welcome';
}

/**
 * What is wrong with the typed organization name, as an i18n key, or `undefined`. An empty one is
 * not said — the Continue gate waits for it — but one that is too long is, where it is typed:
 * unsaid, it only failed at Finish, two steps on (bug 46).
 */
export function workspaceNameError(name: string): string | undefined {
  const value = name.trim();
  if (value.length === 0) return undefined;
  return createOrganizationSchema.shape.name.safeParse(value).error?.issues[0]?.message;
}

/**
 * What is wrong with the typed workspace slug, as an i18n key, or `undefined` when
 * `createOrganization` will accept it.
 *
 * Deliberately the SAME schema the create call parses with, so the wizard cannot
 * drift from the API it submits to. An empty slug is valid — the backend derives
 * one from the name — which is why this is not just `safeParse`.
 *
 * Shared by the Continue gate and the field's inline message so a user is never
 * blocked by a rule they cannot see (ONB-6).
 */
export function workspaceSlugError(slug: string): string | undefined {
  const value = slug.trim();
  if (value.length === 0) return undefined;
  return createOrganizationSchema.shape.slug.safeParse(value).error?.issues[0]?.message;
}
