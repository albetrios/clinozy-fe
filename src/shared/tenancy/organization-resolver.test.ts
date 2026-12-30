import { beforeEach, describe, expect, it, vi } from 'vitest';

import { leaveLostOrganization } from './lost-organization.ts';
import type { MeContext, OrganizationType } from './me-context.ts';
import { ensureMyInvitations, type MyInvitation } from './my-invitations.ts';
import {
  countLandingInvitations,
  resolveRootRedirect,
  resolveRootTarget,
  resolveRootTargetWithInvitations,
  workspaceRedirectForTeamEntry,
} from './organization-resolver.ts';
import { ensureSessionContext } from './session-context.ts';

vi.mock('./session-context.ts', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, ensureSessionContext: vi.fn() };
});

vi.mock('./lost-organization.ts', () => ({ leaveLostOrganization: vi.fn() }));

// No invitations unless a test says so.
vi.mock('./my-invitations.ts', () => ({ ensureMyInvitations: vi.fn(async () => []) }));

const AN_INVITATION = { id: 'inv_x' } as MyInvitation;

function meCtx(
  activeOrganization: MeContext['activeOrganization'],
  onboardingCompleted = true,
): MeContext {
  return {
    user: {
      id: 'usr_1',
      email: 'a@b.test',
      isEmailVerified: true,
      isMfaEnabled: false,
      firstName: 'A',
      lastName: null,
      avatarUrl: null,
      status: 'ACTIVE',
      onboardingCompleted,
      createdAt: 't',
      updatedAt: 't',
    },
    activeOrganization,
    // A member landing in a clinic's rooms can read the org — the realistic
    // default. Tests for the "can't read the active team org" fallback override
    // this to [].
    myPermissions: ['organization:read'],
    globalRole: null,
    organizations: [],
    deploymentFlags: { personalOrganizations: true, teamOrganizations: true },
    personalOrganizationId: null,
  };
}

function activeOrg(type: OrganizationType, slug: string | null) {
  return {
    id: 'org_x',
    name: 'X',
    slug,
    type,
    status: 'ACTIVE' as const,
    logoUrl: null,
    createdAt: 't',
    updatedAt: 't',
  };
}

describe('resolveRootRedirect (`/` → active org from me/context)', () => {
  beforeEach(() => {
    vi.mocked(ensureSessionContext).mockReset();
  });

  // Bug 33: the cached context named the deleted clinic, so `/` led back to its 404.
  it('leaves a lost clinic before it reads where the person belongs', async () => {
    vi.mocked(leaveLostOrganization).mockImplementationOnce(async () => {
      vi.mocked(ensureSessionContext).mockResolvedValue(meCtx(activeOrg('TEAM', 'next')));
    });
    vi.mocked(ensureSessionContext).mockResolvedValue(meCtx(activeOrg('TEAM', 'gone')));
    await expect(resolveRootRedirect()).resolves.toMatchObject({
      params: { organizationSlug: 'next' },
    });
  });

  it('redirects to onboarding when there is no active org and no memberships', async () => {
    vi.mocked(ensureSessionContext).mockResolvedValue(meCtx(null, false));
    await expect(resolveRootRedirect()).resolves.toEqual({ to: '/onboarding' });
  });

  it('redirects to organization picker when there is no active org but user has orgs (team-only)', async () => {
    vi.mocked(ensureSessionContext).mockResolvedValue({
      ...meCtx(null),
      organizations: [{ ...activeOrg('TEAM', 'acme'), isActive: false }],
      deploymentFlags: { personalOrganizations: false, teamOrganizations: true },
    });
    await expect(resolveRootRedirect()).resolves.toEqual({ to: '/organization' });
  });

  it('routes a personal active org to the organization picker (D44)', async () => {
    vi.mocked(ensureSessionContext).mockResolvedValue(meCtx(activeOrg('PERSONAL', null)));
    await expect(resolveRootRedirect()).resolves.toEqual({ to: '/organization' });
  });

  it('routes a team active org to its index, which picks the role home (D25)', async () => {
    vi.mocked(ensureSessionContext).mockResolvedValue(meCtx(activeOrg('TEAM', 'acme')));
    await expect(resolveRootRedirect()).resolves.toEqual({
      to: '/organization/$organizationSlug',
      params: { organizationSlug: 'acme' },
    });
  });

  it('routes a team active org WITHOUT a slug to organization picker when not onboarding', async () => {
    vi.mocked(ensureSessionContext).mockResolvedValue({
      ...meCtx(activeOrg('TEAM', null)),
      organizations: [{ ...activeOrg('TEAM', null), isActive: true }],
      deploymentFlags: { personalOrganizations: false, teamOrganizations: true },
    });
    await expect(resolveRootRedirect()).resolves.toEqual({ to: '/organization' });
  });
});

describe('resolveRootTarget (dual-URL `/` decision — slug variant)', () => {
  it('routes to onboarding when there is no active org and no memberships', () => {
    expect(resolveRootTarget(meCtx(null, false))).toEqual({ to: '/onboarding' });
  });

  it('routes to organization picker when there is no active org but memberships exist (team-only)', () => {
    expect(
      resolveRootTarget({
        ...meCtx(null),
        organizations: [{ ...activeOrg('TEAM', 'acme'), isActive: false }],
        deploymentFlags: { personalOrganizations: false, teamOrganizations: true },
      }),
    ).toEqual({ to: '/organization' });
  });

  it('routes a personal org to the organization picker — a personal workspace has no clinic (D44)', () => {
    expect(resolveRootTarget(meCtx(activeOrg('PERSONAL', null)))).toEqual({
      to: '/organization',
    });
  });

  it('routes no active org to the picker when onboarding is done (personal modes too)', () => {
    expect(resolveRootTarget(meCtx(null))).toEqual({ to: '/organization' });
  });

  it('routes a team org to its home', () => {
    expect(resolveRootTarget(meCtx(activeOrg('TEAM', 'acme')))).toEqual({
      to: '/organization/$organizationSlug',
      params: { organizationSlug: 'acme' },
    });
  });

  it('routes a personal-only deployment to the picker, whatever is active', () => {
    expect(
      resolveRootTarget({
        ...meCtx(activeOrg('TEAM', 'acme')),
        deploymentFlags: { personalOrganizations: true, teamOrganizations: false },
      }),
    ).toEqual({ to: '/organization' });
  });

  it('lands on the picker (not a dead-end) when the active team org is unreadable', () => {
    // Regression: a member whose role lacks organization:read used to resolve
    // into the clinic, get bounced to /unauthorized, and loop on "Go Home".
    expect(
      resolveRootTarget({ ...meCtx(activeOrg('TEAM', 'acme')), myPermissions: [] }),
    ).toEqual({ to: '/organization' });
  });

  it('routes a slugless team to organization picker when not onboarding', () => {
    expect(
      resolveRootTarget({
        ...meCtx(activeOrg('TEAM', null)),
        organizations: [{ ...activeOrg('TEAM', null), isActive: true }],
        deploymentFlags: { personalOrganizations: false, teamOrganizations: true },
      }),
    ).toEqual({ to: '/organization' });
  });
});

describe('workspace surface guards (URL vs me/context)', () => {
  it('allows slug-targeted team entry when there is no active org but memberships exist', () => {
    // The slug chain (requireOrganizationContext) validates membership and
    // performs the switch — bouncing to the picker here would break deep links.
    expect(
      workspaceRedirectForTeamEntry({
        ...meCtx(null),
        organizations: [{ ...activeOrg('TEAM', 'acme'), isActive: false }],
        deploymentFlags: { personalOrganizations: false, teamOrganizations: true },
      }),
    ).toBeNull();
  });

  it('allows organization picker when resolver target is organization picker', () => {
    expect(
      workspaceRedirectForTeamEntry({
        ...meCtx(null),
        organizations: [{ ...activeOrg('TEAM', 'acme'), isActive: false }],
        deploymentFlags: { personalOrganizations: false, teamOrganizations: true },
      }),
    ).toBeNull();
  });

  it('sends team entry to onboarding when there are no orgs yet', () => {
    expect(workspaceRedirectForTeamEntry(meCtx(null, false))).toEqual({
      to: '/onboarding',
    });
  });

  it('allows slug-targeted team entry when the active org is personal (switch-on-navigation)', () => {
    // Regression: this used to redirect to /dashboard, which made every team
    // entry point (org switcher, command palette, direct URL) a dead end once
    // the personal org was active — the user could never switch back to a team.
    expect(workspaceRedirectForTeamEntry(meCtx(activeOrg('PERSONAL', null)))).toBeNull();
  });

  it('lets personal-active sessions stay on the picker — it is where they land', () => {
    // It used to bounce them to the personal `/dashboard`; with that space gone
    // the picker is their landing, so a redirect here would loop.
    expect(workspaceRedirectForTeamEntry(meCtx(activeOrg('PERSONAL', null)))).toBeNull();
  });

  it('still sends slug-targeted team entry to onboarding when the user has not onboarded', () => {
    expect(workspaceRedirectForTeamEntry(meCtx(null, false))).toEqual({
      to: '/onboarding',
    });
  });

  it('allows team entry when a team org is active', () => {
    expect(workspaceRedirectForTeamEntry(meCtx(activeOrg('TEAM', 'acme')))).toBeNull();
  });
});

describe('pending invitations (D84)', () => {
  beforeEach(() => {
    vi.mocked(ensureMyInvitations).mockReset().mockResolvedValue([]);
  });

  it('lands an invited person with no clinic on the picker — before onboarding', () => {
    expect(resolveRootTarget(meCtx(null, false), { pendingInvitations: 1 })).toEqual({
      to: '/organization',
    });
    expect(
      workspaceRedirectForTeamEntry(meCtx(null, false), { pendingInvitations: 1 }),
    ).toBeNull();
  });

  it('shows a member of a clinic the picker while an invitation is pending — to accept it and choose the default', () => {
    expect(
      resolveRootTarget(meCtx(activeOrg('TEAM', 'acme')), { pendingInvitations: 2 }),
    ).toEqual({ to: '/organization' });
    // Only `/` decides that: entering a clinic by its URL is never held up by an invitation.
    expect(
      workspaceRedirectForTeamEntry(meCtx(activeOrg('TEAM', 'acme')), {
        pendingInvitations: 2,
      }),
    ).toBeNull();
  });

  it('opens the clinic straight away with nothing pending', () => {
    expect(
      resolveRootTarget(meCtx(activeOrg('TEAM', 'acme')), { pendingInvitations: 0 }),
    ).toEqual({
      to: '/organization/$organizationSlug',
      params: { organizationSlug: 'acme' },
    });
  });

  it('after an accept the clinic is active, so onboarding (profile only) runs next', () => {
    expect(
      resolveRootTarget(meCtx(activeOrg('TEAM', 'acme'), false), {
        pendingInvitations: 1,
      }),
    ).toEqual({ to: '/onboarding' });
  });

  it('ignores invitations in a personal-only deployment', () => {
    const ctx = meCtx(null, false);
    ctx.deploymentFlags = { personalOrganizations: true, teamOrganizations: false };
    expect(resolveRootTarget(ctx, { pendingInvitations: 1 })).toEqual({
      to: '/onboarding',
    });
  });

  it('reads the invitations in a clinic deployment, never in a personal-only one', async () => {
    vi.mocked(ensureMyInvitations).mockResolvedValue([AN_INVITATION]);

    const personalOnly = meCtx(null, false);
    personalOnly.deploymentFlags = {
      personalOrganizations: true,
      teamOrganizations: false,
    };
    expect(await countLandingInvitations(personalOnly)).toBe(0);
    expect(ensureMyInvitations).not.toHaveBeenCalled();

    expect(await countLandingInvitations(meCtx(activeOrg('TEAM', 'acme')))).toBe(1);
    expect(await resolveRootTargetWithInvitations(meCtx(null, false))).toEqual({
      to: '/organization',
    });
    expect(ensureMyInvitations).toHaveBeenCalledTimes(2);
  });

  it('decides as if there were none when the invitations cannot be read', async () => {
    vi.mocked(ensureMyInvitations).mockRejectedValue(new Error('network'));

    expect(await resolveRootTargetWithInvitations(meCtx(null, false))).toEqual({
      to: '/onboarding',
    });
  });

  it('sends `/` to the picker for an invited member of a clinic', async () => {
    vi.mocked(ensureMyInvitations).mockResolvedValue([AN_INVITATION]);
    vi.mocked(ensureSessionContext).mockResolvedValue(meCtx(activeOrg('TEAM', 'acme')));

    expect(await resolveRootRedirect()).toEqual({ to: '/organization' });
  });

  it('sends `/` to the picker for an invited person with no clinic', async () => {
    vi.mocked(ensureMyInvitations).mockResolvedValue([AN_INVITATION]);
    vi.mocked(ensureSessionContext).mockResolvedValue(meCtx(null, false));

    expect(await resolveRootRedirect()).toEqual({ to: '/organization' });
  });
});
