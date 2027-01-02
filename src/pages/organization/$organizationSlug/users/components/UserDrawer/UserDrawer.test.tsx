import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { presetOfRole } from '@/shared/api/app/access-contracts.ts';
import type * as BranchesApiModule from '@/shared/api/app/branches-api.ts';
import type { BranchOption } from '@/shared/api/app/branches-api.ts';
import {
  fetchMyPreferences,
  saveMyPreferences,
} from '@/shared/api/app/preferences-api.ts';
import { teamMemberOf } from '@/shared/api/app/users-api.ts';
import type { TeamMember } from '@/shared/api/app/users-contracts.ts';
import type * as OrganizationApiModule from '@/shared/api/organization-api.ts';
import type { RoleSummary } from '@/shared/api/organization-contracts.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { useTeam } from '@/shared/hooks/useTeam/index.ts';
import type { ViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { PRESET_CODES } from '@/tests/utils/app-preset-codes.ts';
import { fixtureActiveBranches } from '@/tests/utils/app-shell-doubles.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';
import { member, PLATFORM_ROLES } from '@/tests/utils/team-doubles.ts';

import { USERS_ADMIN_CODES } from '../../__tests__/integration/users-test-router.tsx';
import { UserDrawer } from './UserDrawer.tsx';

const viewport = vi.hoisted(() => ({ tier: 'desktop' as ViewportTier }));
vi.mock('@/shared/hooks/useViewportTier/index.ts', () => ({
  useViewportTier: () => viewport.tier,
  readViewportTier: () => viewport.tier,
}));

const api = vi.hoisted(() => ({
  listMembers: vi.fn(),
  listRoles: vi.fn(),
  getRolePermissions: vi.fn(),
  updateMember: vi.fn(),
  inviteMember: vi.fn(),
}));
const writes = vi.hoisted(() => ({ resend: vi.fn() }));
vi.mock('@/shared/hooks/useInvitations/index.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useResendInvitation: () => ({ mutate: writes.resend, isPending: false }),
}));

const branchesApi = vi.hoisted(() => ({ fetchActiveBranches: vi.fn() }));
vi.mock('@/shared/api/app/branches-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof BranchesApiModule>()),
  ...branchesApi,
}));

vi.mock('@/shared/api/organization-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof OrganizationApiModule>()),
  ...api,
}));

const ACCESS = {
  resolved: true,
  canWrite: true,
  canDelete: false,
  canLeave: false,
  canResend: false,
  canGiveRole: () => true,
};

/** A role's codes, as clinozy-be provisions the preset it is. */
function codesOf(roleId: string) {
  const role = Object.values(PLATFORM_ROLES).find((each) => each.id === roleId);
  const preset = role ? presetOfRole(role) : null;
  return Promise.resolve(preset ? [...PRESET_CODES[preset]] : ['organization:read']);
}

const roleChip = (role: keyof typeof PLATFORM_ROLES) =>
  `user-drawer-roles-${PLATFORM_ROLES[role].id}`;

beforeEach(() => {
  viewport.tier = 'desktop';
  useOrganizationStore.getState().setOrganization('org_test', 'acme');
  useOrganizationStore.getState().setPermissions(USERS_ADMIN_CODES);
  useAuthStore.getState().setUser({
    id: 'usr_riya',
    email: 'riya@cresence.skin',
    role: 'user',
    name: 'Riya Shah',
  });
  api.listMembers.mockResolvedValue({ rows: [], next: null, hasMore: false });
  api.listRoles.mockResolvedValue({
    rows: Object.values(PLATFORM_ROLES),
    next: null,
    hasMore: false,
  });
  api.getRolePermissions.mockImplementation(codesOf);
  branchesApi.fetchActiveBranches.mockReset();
  // The fixture clinic's branches, as the app shell's doubles answer them; a test that needs
  // its own sets them.
  branchesApi.fetchActiveBranches.mockImplementation(() => fixtureActiveBranches());
});
afterEach(() => {
  useOrganizationStore.getState().clearPermissions();
  useAuthStore.getState().clearAuth();
});

/** The New user drawer, once its form is up. */
async function openCreate(access = ACCESS) {
  renderWithProviders(
    <UserDrawer
      mode="create"
      open
      access={access}
      onClose={vi.fn()}
      onCreated={vi.fn()}
    />,
  );
  await screen.findByTestId('user-drawer-step-profile');
  return screen.getByTestId('user-drawer');
}

describe('UserDrawer — New user (users.md:99–124)', () => {
  it('opens on step 1 with the header, badges, Quick fill and the starting values', async () => {
    const panel = await openCreate();
    expect(within(panel).getByText('New user')).toBeInTheDocument();
    expect(
      within(panel).getByText('Sign-in, roles, branches and working hours'),
    ).toBeInTheDocument();
    const badges = within(panel).getByTestId('user-drawer-badges');
    expect(badges).toHaveTextContent('Front desk');
    expect(badges).toHaveTextContent('Mon–Sat · 10:00–19:00');
    // Not a member yet: no status is claimed (bug 39).
    expect(badges).not.toHaveTextContent(/Active|Invited/);
    expect(within(panel).getByTestId(roleChip('front_desk'))).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // The rooms the Front desk preset's codes view.
    expect(await within(panel).findByTestId('user-drawer-access')).toHaveTextContent(
      'Leads · Appointments · Patients · Clinic stock · Payments · Tasks · Offerings',
    );
    // A new user is invited by email: their name is theirs to set.
    expect(within(panel).queryByTestId('user-drawer-name')).toBeNull();
    expect(within(panel).getByTestId('user-drawer-summary')).toHaveTextContent(
      /^New user · Front desk/,
    );
    expect(await axeForDialog(panel)).toHaveNoViolations();
  });

  it('keeps the roles in pick order — the first is the main role — and widens access', async () => {
    const user = userEvent.setup();
    const panel = await openCreate();
    await user.click(within(panel).getByTestId(roleChip('pharmacist')));
    expect(within(panel).getByTestId('user-drawer-summary')).toHaveTextContent(
      'Front desk + Pharmacist',
    );
    await waitFor(() =>
      expect(within(panel).getByTestId('user-drawer-access')).toHaveTextContent(
        'Leads · Appointments · Patients · Medical · Clinic stock · Payments · Tasks · Offerings',
      ),
    );
    await user.click(within(panel).getByTestId(roleChip('front_desk')));
    await user.click(within(panel).getByTestId(roleChip('pharmacist')));
    expect(within(panel).getByTestId('user-drawer-access')).toHaveTextContent(
      'Pick a role',
    );
  });

  it('gives Admin access to all nine sections', async () => {
    const user = userEvent.setup();
    const panel = await openCreate();
    await user.click(within(panel).getByTestId(roleChip('admin')));
    await waitFor(() =>
      expect(within(panel).getByTestId('user-drawer-access')).toHaveTextContent(
        'Leads · Appointments · Patients · Medical · Clinic stock · Payments · Tasks · Offerings · Users',
      ),
    );
  });

  it('fills the preset’s role, days, hours and commission from Quick fill — not the colour', async () => {
    const user = userEvent.setup();
    const panel = await openCreate();
    await user.click(within(panel).getByTestId('user-drawer-colour-plum'));
    await user.click(within(panel).getByTestId('user-drawer-quick-fill-pharmacist'));
    const badges = within(panel).getByTestId('user-drawer-badges');
    expect(badges).toHaveTextContent('Pharmacist');
    expect(badges).toHaveTextContent('Every day · 09:00–21:00');
    expect(within(panel).getByTestId(roleChip('pharmacist'))).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(panel).getByTestId(roleChip('front_desk'))).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(within(panel).getByTestId('user-drawer-colour-plum')).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('marks the picked colour "✓" while the person has no name yet', async () => {
    const panel = await openCreate();
    expect(within(panel).getByTestId('user-drawer-colour-sky')).toHaveTextContent('✓');
  });

  // QA-03 (same pattern): Profile read "Complete" over an email or mobile the save refuses.
  it('flags Profile once left with an email or mobile the save would refuse — never done', async () => {
    const user = userEvent.setup();
    const panel = await openCreate();
    const profile = () => within(panel).getByTestId('user-drawer-step-profile');
    const head = () => within(panel).getByTestId('user-drawer-step-profile-trigger');
    await user.type(within(panel).getByTestId('user-drawer-email'), 'kavya-at-clinic');
    await user.type(within(panel).getByTestId('user-drawer-mobile'), '98250');
    await user.click(within(panel).getByTestId('user-drawer-step-hours-trigger'));

    expect(profile()).toHaveAttribute('data-status', 'missing');
    expect(head()).toHaveTextContent('Enter a valid email address');
    expect(head()).not.toHaveTextContent('Complete');

    await user.click(head());
    await user.clear(within(panel).getByTestId('user-drawer-email'));
    await user.type(within(panel).getByTestId('user-drawer-email'), 'kavya@clinic.com');
    await user.click(within(panel).getByTestId('user-drawer-step-hours-trigger'));
    expect(head()).toHaveTextContent('Mobile needs 10 digits');

    await user.click(head());
    await user.type(within(panel).getByTestId('user-drawer-mobile'), '44120');
    await user.click(within(panel).getByTestId('user-drawer-step-hours-trigger'));
    expect(profile()).toHaveAttribute('data-status', 'done');
  });

  it('is view only without the right to invite, with the read-only note', async () => {
    const panel = await openCreate({ ...ACCESS, canWrite: false });
    expect(within(panel).queryByTestId('user-drawer-save')).toBeNull();
    expect(within(panel).queryByTestId('user-drawer-quick-fill')).toBeNull();
    expect(
      within(panel).getByText('View only · your role can’t change this'),
    ).toBeInTheDocument();
  });

  it('shows its skeleton, not "View only", until the access is known', async () => {
    renderWithProviders(
      <UserDrawer
        mode="create"
        open
        access={{ ...ACCESS, resolved: false, canWrite: false }}
        onClose={vi.fn()}
        onCreated={vi.fn()}
      />,
    );
    const panel = await screen.findByTestId('user-drawer');
    expect(within(panel).getByTestId('skeleton-rows')).toBeInTheDocument();
    expect(
      within(panel).queryByText('View only · your role can’t change this'),
    ).toBeNull();
  });

  it('is the full screen on a phone, its × inside the header', async () => {
    viewport.tier = 'phone';
    const panel = await openCreate();
    expect(within(panel).getByTestId('user-drawer-close').className).toContain('end-2');
  });
});

/** The Edit user drawer for `teamMember`, once its form is up. */
async function openEdit(teamMember: TeamMember, access = { ...ACCESS, canResend: true }) {
  renderWithProviders(
    <UserDrawer
      mode="edit"
      open
      member={teamMember}
      access={access}
      onClose={vi.fn()}
      onSaved={vi.fn()}
      onDelete={vi.fn()}
      onLeave={vi.fn()}
    />,
  );
  await screen.findByTestId('user-drawer-step-profile');
  return screen.getByTestId('user-drawer');
}

/** The drawer as Users opens it: on the Team's own read. */
function OpenedUser({
  membershipId,
  onSaved,
}: {
  membershipId: string;
  onSaved: () => void;
}) {
  const { members } = useTeam();
  return (
    <UserDrawer
      mode="edit"
      open
      member={members.find((row) => row.membershipId === membershipId)}
      access={ACCESS}
      onClose={vi.fn()}
      onSaved={onSaved}
      onDelete={vi.fn()}
      onLeave={vi.fn()}
    />
  );
}

describe('UserDrawer — Edit user', () => {
  it('a stale save offers Reload: the member as saved shows, and the next save is guarded by it', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    const errorToast = vi.spyOn(notify, 'error').mockReturnValue('');
    const opened = member('reenal', 'reenal@cresence.skin', [PLATFORM_ROLES.doctor], {
      phone: '+919825044120',
    });
    const fresh = {
      ...opened,
      phone: '+919825044121',
      roleIds: [PLATFORM_ROLES.therapist.id],
      updatedAt: '2026-10-10T07:30:00.000Z',
    };
    api.listMembers.mockResolvedValueOnce({ rows: [opened], next: null, hasMore: false });
    api.listMembers.mockResolvedValue({ rows: [fresh], next: null, hasMore: false });
    api.updateMember.mockRejectedValueOnce(
      new HttpError('HTTP 409', 409, '/tenancy/organization/memberships', 'PATCH', {
        error: { reason: 'record_changed' },
      }),
    );
    api.updateMember.mockResolvedValueOnce(fresh);
    renderWithProviders(<OpenedUser membershipId={opened.id} onSaved={onSaved} />);
    await screen.findByTestId('user-drawer-step-profile');
    const panel = screen.getByTestId('user-drawer');
    await user.click(within(panel).getByTestId('user-drawer-colour-butter'));
    await user.click(within(panel).getByTestId('user-drawer-save'));

    await waitFor(() => expect(errorToast).toHaveBeenCalled());
    expect(onSaved).not.toHaveBeenCalled();
    const [, options] = errorToast.mock.lastCall as unknown as [
      string,
      { action: { label: string; onClick: () => void } },
    ];
    expect(options.action.label).toBe('Reload');
    await act(async () => options.action.onClick());
    await waitFor(() =>
      expect(within(panel).getByTestId(roleChip('therapist'))).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
    expect(within(panel).getByTestId('user-drawer-mobile')).toHaveValue('98250 44121');
    expect(within(panel).getByTestId('user-drawer-badges')).toHaveTextContent(
      'Therapist',
    );

    await user.click(within(panel).getByTestId('user-drawer-colour-butter'));
    await user.click(within(panel).getByTestId('user-drawer-save'));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    // Only the colour, on the new version — their mobile and role stay.
    expect(api.updateMember).toHaveBeenLastCalledWith(
      expect.objectContaining({
        change: { tone: 'butter', expectedUpdatedAt: '2026-10-10T07:30:00.000Z' },
      }),
    );
    errorToast.mockRestore();
  });

  describe('taking a doctor off branches where they still have visits to come (#202)', () => {
    /** The fixture clinic's first two open branches — the doctor works at both. */
    async function twoBranches() {
      const [main, other] = await fixtureActiveBranches();
      if (!(main && other)) throw new Error('the fixture clinic has two open branches');
      return { main, other };
    }
    const doctorAt = (branchIds: string[], name = 'Dr. Nitin Rao') =>
      member('nitin', 'nitin@cresence.skin', [PLATFORM_ROLES.doctor], {
        name,
        branchIds,
      });

    /** Save the doctor's drawer once — `clicks` at once — with what clinozy-be answers. */
    async function saveDoctor(
      removedBranches: unknown,
      clicks = 1,
      name?: string,
      roles: RoleSummary[] = [PLATFORM_ROLES.doctor],
    ) {
      const user = userEvent.setup();
      const onSaved = vi.fn();
      warningSpy?.mockRestore();
      const warning = vi.spyOn(notify, 'warning').mockReturnValue('');
      warningSpy = warning;
      const { main, other } = await twoBranches();
      const doctor = {
        ...doctorAt([main.id, other.id], name),
        roleIds: roles.map((role) => role.id),
        roleId: roles[0]?.id ?? '',
      };
      api.listMembers.mockResolvedValue({ rows: [doctor], next: null, hasMore: false });
      api.updateMember.mockResolvedValue(
        removedBranches === undefined ? doctor : { ...doctor, removedBranches },
      );
      const view = renderWithProviders(
        <OpenedUser membershipId={doctor.id} onSaved={onSaved} />,
      );
      await screen.findByTestId('user-drawer-step-profile');
      const panel = screen.getByTestId('user-drawer');
      await user.click(within(panel).getByTestId('user-drawer-colour-butter'));
      const save = within(panel).getByTestId('user-drawer-save');
      await Promise.all(Array.from({ length: clicks }, () => user.click(save)));
      await waitFor(() => expect(onSaved).toHaveBeenCalled());
      return { ...view, warning, doctor };
    }

    let warningSpy: { mockRestore: () => void } | null = null;
    afterEach(() => {
      warningSpy?.mockRestore();
      warningSpy = null;
    });

    it('says how many for each branch left, by name and branch, linking to their visits', async () => {
      const { main: first, other: second } = await twoBranches();
      // The header shows another branch: the link must not open an empty list.
      await saveMyPreferences({ branchFilter: [second.id] });
      const { warning, router, doctor } = await saveDoctor([
        { branchId: first.id, comingVisits: 3 },
        { branchId: second.id, comingVisits: 1 },
      ]);
      expect(warning).toHaveBeenCalledTimes(2);
      const [main, north] = warning.mock.calls as unknown as [
        string,
        { action: { label: string; onClick: () => void } },
      ][];
      expect(main?.[0]).toContain('Dr. Nitin Rao');
      expect(main?.[0]).toContain('still has 3 coming visits at');
      expect(main?.[0]).toContain(first.name);
      expect(north?.[0]).toContain('still has 1 coming visit at');
      expect(north?.[0]).toContain(second.name);
      for (const [message] of warning.mock.calls)
        expect(message).not.toMatch(/mem_|brn_/);
      expect(main?.[1]).toMatchObject({
        id: `user-coming-visits-${doctor.id}-${first.id}`,
      });
      expect(main?.[1].action.label).toBe('See visits');
      await act(async () => main?.[1].action.onClick());
      await waitFor(() =>
        expect(router.state.location.pathname).toBe('/organization/acme/appointments'),
      );
      expect(router.state.location.search).toEqual({ doctor: doctor.id });
      // The header's branch filter is now the branch they left, saved as a pick there is.
      await waitFor(async () =>
        expect((await fetchMyPreferences()).branchFilter).toEqual([first.id]),
      );
    });

    it('says "a branch they left" for a branch the screen cannot name, and "A team member" with no name', async () => {
      const { warning } = await saveDoctor(
        [{ branchId: 'brn_gone00000000000000000', comingVisits: 2 }],
        1,
        '',
      );
      expect(warning).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining('still has 2 coming visits at'),
        expect.anything(),
      );
      const [message] = warning.mock.calls[0] as [string];
      expect(message).toContain('A team member');
      expect(message).toContain('a branch they left');
      expect(message).not.toMatch(/mem_|brn_/);
    });

    it('a therapist: says how many, with no link — the list finds visits by doctor only', async () => {
      const { main } = await twoBranches();
      const { warning } = await saveDoctor(
        [{ branchId: main.id, comingVisits: 2 }],
        1,
        'Meera Joshi',
        [PLATFORM_ROLES.therapist],
      );
      expect(warning).toHaveBeenCalledTimes(1);
      const [message, options] = warning.mock.calls[0] as unknown as [string, object];
      expect(message).toContain('Meera Joshi still has 2 coming visits at');
      expect(message).toContain('pick someone else');
      expect(options).not.toHaveProperty('action');
    });

    it('the invite path says it too, from the invite’s answer', async () => {
      const user = userEvent.setup();
      warningSpy = vi.spyOn(notify, 'warning').mockReturnValue('');
      const { main } = await twoBranches();
      const invited = member('kavya', 'kavya@clinic.com', [PLATFORM_ROLES.doctor], {
        status: 'invited',
        branchIds: [],
      });
      api.inviteMember.mockResolvedValue({
        ...invited,
        removedBranches: [{ branchId: main.id, comingVisits: 4 }],
      });
      const panel = await openCreate();
      await user.click(within(panel).getByTestId('user-drawer-quick-fill-doctor'));
      await user.type(within(panel).getByTestId('user-drawer-email'), 'kavya@clinic.com');
      await user.click(within(panel).getByTestId('user-drawer-save'));
      await waitFor(() => expect(api.inviteMember).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(notify.warning).toHaveBeenCalledExactlyOnceWith(
          expect.stringContaining('still has 4 coming visits at'),
          expect.objectContaining({ id: `user-coming-visits-${invited.id}-${main.id}` }),
        ),
      );
      expect(vi.mocked(notify.warning).mock.calls[0]?.[0]).toContain(main.name);
    });

    it('says nothing more for a branch with none, a repeated save that left none, or an older server', async () => {
      const { main } = await twoBranches();
      for (const answer of [[{ branchId: main.id, comingVisits: 0 }], [], undefined]) {
        const { warning, unmount } = await saveDoctor(answer);
        expect(warning).not.toHaveBeenCalled();
        unmount();
      }
    });

    it('a double click saves once and says it once', async () => {
      const { main } = await twoBranches();
      const { warning } = await saveDoctor([{ branchId: main.id, comingVisits: 2 }], 2);
      expect(api.updateMember).toHaveBeenCalledTimes(1);
      expect(warning).toHaveBeenCalledTimes(1);
    });
  });

  it('shows the name read-only — the person sets it on their own profile — and the roles held', async () => {
    const panel = await openEdit(
      teamMemberOf(
        member('reenal', 'reenal@cresence.skin', [PLATFORM_ROLES.doctor], {
          name: 'Dr. Reenal Chaniyara',
          staffNumber: 11,
        }),
        null,
      ),
    );
    expect(within(panel).getByTestId('user-drawer-name')).toHaveValue(
      'Dr. Reenal Chaniyara',
    );
    expect(within(panel).getByTestId('user-drawer-name')).toHaveAttribute('readonly');
    expect(within(panel).getByTestId('user-drawer-email')).toHaveAttribute('readonly');
    expect(within(panel).getByTestId(roleChip('doctor'))).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(panel).getByTestId('user-drawer-colour-sky')).toHaveTextContent('RC');
  });

  it('keeps the owner’s roles as they are', async () => {
    const panel = await openEdit(
      teamMemberOf(member('owner', 'owner@cresence.skin', [PLATFORM_ROLES.owner]), null),
    );
    expect(within(panel).getByTestId(roleChip('doctor'))).toBeDisabled();
  });

  it('resends an expired invitation by the membership', async () => {
    const user = userEvent.setup();
    const invited = teamMemberOf(
      member('new', 'new@clinic.com', [PLATFORM_ROLES.front_desk], {
        status: 'invited',
        joinedAt: '',
        invitation: { id: 'inv_new', expiresAt: '2020-01-01T00:00:00.000Z' },
      }),
      null,
    );
    const panel = await openEdit(invited);
    await user.click(within(panel).getByTestId('user-drawer-step-hours-trigger'));
    expect(await within(panel).findByTestId('user-drawer-invitation')).toHaveTextContent(
      'Invitation expired',
    );
    await user.click(within(panel).getByTestId('user-drawer-resend'));
    expect(writes.resend).toHaveBeenCalledWith(invited.membershipId);
  });
});

/*
 * Bug 39: the badge read the form's switch, so an invited person's form said "Active".
 */
describe('UserDrawer — the status badge says what the Team says', () => {
  const invited = member('kavya', 'kavya@clinic.com', [PLATFORM_ROLES.front_desk], {
    status: 'invited',
    joinedAt: '',
    invitation: { id: 'inv_kavya', expiresAt: '2999-01-01T00:00:00.000Z' },
  });
  const badges = () => screen.getByTestId('user-drawer-badges');

  it('Invited, in the drawer’s header and the closed step’s peek', async () => {
    const panel = await openEdit(teamMemberOf(invited, null));
    expect(within(badges()).getByText('Invited')).toBeInTheDocument();
    expect(badges()).not.toHaveTextContent('Active');
    expect(within(panel).getByTestId('user-drawer-step-hours')).toHaveTextContent(
      'Invited',
    );
    expect(await axeForDialog(panel)).toHaveNoViolations();
  });

  it('Invitation expired', async () => {
    await openEdit(
      teamMemberOf(
        {
          ...invited,
          invitation: { id: 'inv_kavya', expiresAt: '2020-01-01T00:00:00.000Z' },
        },
        null,
      ),
    );
    expect(within(badges()).getByText('Invitation expired')).toBeInTheDocument();
    expect(badges()).not.toHaveTextContent('Active');
  });

  it('Active or Inactive for someone who joined, following the switch', async () => {
    const user = userEvent.setup();
    const panel = await openEdit(
      teamMemberOf(
        member('reenal', 'reenal@cresence.skin', [PLATFORM_ROLES.doctor]),
        null,
      ),
    );
    expect(within(badges()).getByText('Active')).toBeInTheDocument();
    await user.click(within(panel).getByTestId('user-drawer-step-hours-trigger'));
    await user.click(await within(panel).findByTestId('user-drawer-status'));
    expect(within(badges()).getByText('Inactive')).toBeInTheDocument();
  });

  it.each([
    ['accepts', 'active', 'Active'],
    ['accepts and is made inactive elsewhere', 'suspended', 'Inactive'],
  ] as const)(
    'follows the Team when the person %s behind the open form, and a save sends no status',
    async (_what, status, label) => {
      const user = userEvent.setup();
      const onSaved = vi.fn();
      api.updateMember.mockReset();
      api.updateMember.mockResolvedValue(invited);
      api.listMembers.mockResolvedValueOnce({
        rows: [invited],
        next: null,
        hasMore: false,
      });
      api.listMembers.mockResolvedValue({
        rows: [
          { ...invited, status, invitation: null, joinedAt: '2026-10-10T07:30:00.000Z' },
        ],
        next: null,
        hasMore: false,
      });
      const { queryClient } = renderWithProviders(
        <OpenedUser membershipId={invited.id} onSaved={onSaved} />,
      );
      await screen.findByTestId('user-drawer-step-profile');
      const panel = screen.getByTestId('user-drawer');
      expect(within(badges()).getByText('Invited')).toBeInTheDocument();

      await act(() => queryClient.invalidateQueries());
      expect(await within(badges()).findByText(label)).toBeInTheDocument();
      expect(badges()).not.toHaveTextContent('Invited');
      await user.click(within(panel).getByTestId('user-drawer-step-hours-trigger'));
      expect(await within(panel).findByTestId('user-drawer-status')).toBeDisabled();

      await user.click(within(panel).getByTestId('user-drawer-step-profile-trigger'));
      await user.click(await within(panel).findByTestId('user-drawer-colour-butter'));
      await user.click(within(panel).getByTestId('user-drawer-save'));
      await waitFor(() => expect(onSaved).toHaveBeenCalled());
      expect(api.updateMember).toHaveBeenCalledWith(
        expect.objectContaining({
          change: { tone: 'butter', expectedUpdatedAt: invited.updatedAt },
        }),
      );
    },
  );
});

/*
 * Iteration 19 #205: an invitation's email could be typed over, and Save said "saved" while
 * nothing was sent (clinozy-be's edit takes no email).
 */
describe('UserDrawer — the email is the sign-in id (#205)', () => {
  const invited = member('ivy', 'ivy@exmaple.com', [PLATFORM_ROLES.front_desk], {
    status: 'invited',
    joinedAt: '',
    invitation: { id: 'inv_ivy', expiresAt: '2999-01-01T00:00:00.000Z' },
  });

  it('locks an invited person’s email and says what to do with a wrong one', async () => {
    const panel = await openEdit(teamMemberOf(invited, null), {
      ...ACCESS,
      canDelete: true,
    });
    expect(within(panel).getByTestId('user-drawer-email')).toHaveAttribute('readonly');
    expect(panel).toHaveTextContent(
      'Wrong address? Delete this invitation and invite again',
    );
  });

  it('says it on a wrapping line under the email, which the input is described by', async () => {
    const panel = await openEdit(teamMemberOf(invited, null), {
      ...ACCESS,
      canDelete: true,
    });
    const line = within(panel).getByTestId('user-drawer-email-invited');
    expect(line).toHaveTextContent(
      'Wrong address? Delete this invitation and invite again',
    );
    expect(line).not.toHaveClass('truncate');
    expect(within(panel).getByTestId('user-drawer-email')).toHaveAccessibleDescription(
      'Wrong address? Delete this invitation and invite again',
    );
  });

  it('tells a viewer who may not delete the invitation to ask someone who can', async () => {
    const panel = await openEdit(teamMemberOf(invited, null), {
      ...ACCESS,
      canDelete: false,
    });
    expect(within(panel).getByTestId('user-drawer-email')).toHaveAttribute('readonly');
    expect(panel).toHaveTextContent(
      'Wrong address? Ask someone who can remove people to invite again',
    );
    expect(panel).not.toHaveTextContent('Delete this invitation');
  });

  it('keeps a joined person’s email locked, without the invitation’s line', async () => {
    const panel = await openEdit(
      teamMemberOf(member('joy', 'joy@clinic.com', [PLATFORM_ROLES.doctor]), null),
    );
    expect(within(panel).getByTestId('user-drawer-email')).toHaveAttribute('readonly');
    expect(panel).not.toHaveTextContent('Wrong address?');
  });

  it('leaves a new user’s email open', async () => {
    const panel = await openCreate();
    expect(within(panel).getByTestId('user-drawer-email')).not.toHaveAttribute(
      'readonly',
    );
    expect(panel).not.toHaveTextContent('Wrong address?');
  });

  it('never says "saved" when nothing changed — even on a double click — and sends nothing', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    const success = vi.spyOn(notify, 'success');
    api.updateMember.mockReset();
    api.listMembers.mockResolvedValue({ rows: [invited], next: null, hasMore: false });
    renderWithProviders(<OpenedUser membershipId={invited.id} onSaved={onSaved} />);
    await screen.findByTestId('user-drawer-step-profile');
    const save = within(screen.getByTestId('user-drawer')).getByTestId(
      'user-drawer-save',
    );
    await user.dblClick(save);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.updateMember).not.toHaveBeenCalled();
    expect(success).not.toHaveBeenCalled();
    success.mockRestore();
  });

  it('still saves an invited person’s mobile', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    api.updateMember.mockReset();
    api.updateMember.mockResolvedValue(invited);
    api.listMembers.mockResolvedValue({ rows: [invited], next: null, hasMore: false });
    renderWithProviders(<OpenedUser membershipId={invited.id} onSaved={onSaved} />);
    await screen.findByTestId('user-drawer-step-profile');
    const panel = screen.getByTestId('user-drawer');
    await user.type(within(panel).getByTestId('user-drawer-mobile'), '9825044121');
    await user.click(within(panel).getByTestId('user-drawer-save'));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.updateMember).toHaveBeenCalledWith(
      expect.objectContaining({
        change: { phone: '+919825044121', expectedUpdatedAt: invited.updatedAt },
      }),
    );
  });
});

/*
 * Iteration 19 #174: a manager whose role lacks a doctor's codes was offered Doctor, and
 * clinozy-be refused the invitation ("You cannot grant a permission you do not hold").
 */
describe('UserDrawer — roles beyond the viewer’s own access (#174)', () => {
  const doctorId = PLATFORM_ROLES.doctor.id;
  const manager = { ...ACCESS, canGiveRole: (roleId: string) => roleId !== doctorId };

  it('dims Doctor, names it under the chips with the reason, and does not take it', async () => {
    const user = userEvent.setup();
    const panel = await openCreate(manager);
    const line = within(panel).getByTestId('user-drawer-roles-beyond');
    expect(line).toHaveTextContent('Doctor: you can only give access you have yourself');
    expect(line).not.toHaveTextContent('Front desk');
    expect(within(panel).getByTestId(roleChip('doctor'))).toHaveAttribute(
      'title',
      'You can only give access you have yourself',
    );
    expect(within(panel).getByTestId(roleChip('doctor'))).toBeDisabled();
    expect(within(panel).getByTestId(roleChip('front_desk'))).toBeEnabled();
    expect(
      within(panel).getByRole('group', { name: 'Roles' }),
    ).toHaveAccessibleDescription('Doctor: you can only give access you have yourself');
    await user.click(within(panel).getByTestId(roleChip('doctor')));
    expect(within(panel).getByTestId(roleChip('doctor'))).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    // A role within reach is still picked.
    await user.click(within(panel).getByTestId(roleChip('pharmacist')));
    expect(within(panel).getByTestId(roleChip('pharmacist'))).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('Quick fill Doctor fills the week and pay, never the role it may not give', async () => {
    const user = userEvent.setup();
    const panel = await openCreate(manager);
    await user.click(within(panel).getByTestId('user-drawer-quick-fill-doctor'));
    expect(within(panel).getByTestId(roleChip('doctor'))).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(within(panel).getByTestId(roleChip('front_desk'))).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  describe('a picked role beyond reach (review: it could not be taken off)', () => {
    const heldDoctor = member('dev', 'dev@clinic.com', [PLATFORM_ROLES.doctor]);

    it('keeps a held one enabled so it can come off — then dims it, even on a double click', async () => {
      const user = userEvent.setup();
      api.updateMember.mockReset();
      api.updateMember.mockResolvedValue(heldDoctor);
      const panel = await openEdit(teamMemberOf(heldDoctor, null), manager);
      const chip = within(panel).getByTestId(roleChip('doctor'));
      expect(chip).toHaveAttribute('aria-pressed', 'true');
      expect(chip).toBeEnabled();
      expect(chip).toHaveAttribute('title', 'You can only give access you have yourself');
      await user.dblClick(chip);
      expect(chip).toHaveAttribute('aria-pressed', 'false');
      expect(chip).toBeDisabled();
      await user.click(within(panel).getByTestId(roleChip('front_desk')));
      await user.click(within(panel).getByTestId('user-drawer-save'));
      await waitFor(() => expect(api.updateMember).toHaveBeenCalled());
      expect(api.updateMember).toHaveBeenCalledWith(
        expect.objectContaining({
          change: expect.objectContaining({ roleIds: [PLATFORM_ROLES.front_desk.id] }),
        }),
      );
    });

    it('still saves another field of someone who holds it — the role is not sent', async () => {
      const user = userEvent.setup();
      api.updateMember.mockReset();
      api.updateMember.mockResolvedValue(heldDoctor);
      const panel = await openEdit(teamMemberOf(heldDoctor, null), manager);
      await user.click(within(panel).getByTestId('user-drawer-colour-butter'));
      await user.click(within(panel).getByTestId('user-drawer-save'));
      await waitFor(() => expect(api.updateMember).toHaveBeenCalled());
      expect(api.updateMember).toHaveBeenCalledWith(
        expect.objectContaining({
          change: { tone: 'butter', expectedUpdatedAt: heldDoctor.updatedAt },
        }),
      );
    });

    it('while the reach is unknown: nothing new is pickable, the picked one still comes off', async () => {
      const user = userEvent.setup();
      const panel = await openCreate({ ...ACCESS, canGiveRole: () => false });
      const frontDesk = within(panel).getByTestId(roleChip('front_desk'));
      expect(frontDesk).toHaveAttribute('aria-pressed', 'true');
      expect(frontDesk).toBeEnabled();
      expect(within(panel).getByTestId(roleChip('pharmacist'))).toBeDisabled();
      await user.click(frontDesk);
      expect(frontDesk).toHaveAttribute('aria-pressed', 'false');
      expect(frontDesk).toBeDisabled();
    });
  });

  it('shows no line when every role is within reach', async () => {
    const panel = await openCreate();
    expect(within(panel).queryByTestId('user-drawer-roles-beyond')).toBeNull();
  });
});

/** An open branch, as the header picker reads it. */
const branchOption = (id: string, name: string, isMain: boolean): BranchOption => ({
  id,
  name,
  tone: isMain ? 'mint' : 'lav',
  isMain,
  opensAt: '10:00',
  closesAt: '19:00',
  workingDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
});

/*
 * Iteration 19 #111 (review): the branch chips only know open branches, and the branch set was
 * read live while the form was open.
 */
describe('UserDrawer — branches closed for a while (#111)', () => {
  const ADAJAN = branchOption('brn_adajan000000000000000', 'Adajan', true);
  const VESU = branchOption('brn_vesu00000000000000000', 'Vesu', false);
  const CLOSED = 'brn_closed000000000000000';

  /** The Edit drawer over its own query client, saving through the mocked PATCH. */
  async function openWithBranches(teamMember: TeamMember) {
    const onSaved = vi.fn();
    api.updateMember.mockReset();
    api.updateMember.mockResolvedValue(teamMember);
    const view = renderWithProviders(
      <UserDrawer
        mode="edit"
        open
        member={teamMember}
        access={ACCESS}
        onClose={vi.fn()}
        onSaved={onSaved}
        onDelete={vi.fn()}
        onLeave={vi.fn()}
      />,
    );
    await screen.findByTestId('user-drawer-step-profile');
    return { ...view, onSaved, panel: screen.getByTestId('user-drawer') };
  }

  it('picking an open branch keeps the closed one the person is on', async () => {
    const user = userEvent.setup();
    branchesApi.fetchActiveBranches.mockResolvedValue([ADAJAN, VESU]);
    const { panel, onSaved } = await openWithBranches(
      teamMemberOf(
        member('kavya', 'kavya@clinic.com', [PLATFORM_ROLES.counsellor], {
          branchIds: [ADAJAN.id, CLOSED],
        }),
        null,
      ),
    );
    await user.click(await within(panel).findByTestId(`user-drawer-branches-${VESU.id}`));
    await user.click(within(panel).getByTestId('user-drawer-save'));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const [{ change }] = api.updateMember.mock.lastCall as [
      { change: { branchIds: string[] } },
    ];
    expect([...change.branchIds].sort()).toEqual([ADAJAN.id, CLOSED, VESU.id].sort());
  });

  it('a branch closing while the drawer is open does not drop the edit already made', async () => {
    const user = userEvent.setup();
    branchesApi.fetchActiveBranches.mockResolvedValue([ADAJAN, VESU]);
    const success = vi.spyOn(notify, 'success');
    const { panel, onSaved, queryClient } = await openWithBranches(
      teamMemberOf(
        member('kavya', 'kavya@clinic.com', [PLATFORM_ROLES.counsellor], {
          name: 'Kavya Rao',
          branchIds: [ADAJAN.id],
        }),
        null,
      ),
    );
    await user.click(await within(panel).findByTestId(`user-drawer-branches-${VESU.id}`));
    // Vesu closes behind the open form: one open branch is left.
    branchesApi.fetchActiveBranches.mockResolvedValue([ADAJAN]);
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(branchesApi.fetchActiveBranches).toHaveBeenCalledTimes(2));
    await user.click(within(panel).getByTestId('user-drawer-save'));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.updateMember).toHaveBeenCalledWith(
      expect.objectContaining({
        change: expect.objectContaining({ branchIds: [ADAJAN.id, VESU.id] }),
      }),
    );
    expect(success).toHaveBeenCalledWith('Kavya Rao saved');
    success.mockRestore();
  });
});
