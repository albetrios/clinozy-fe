import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import { HttpError } from '@/shared/errors/HttpError.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

const { api, team, me, session, navigate, toast } = vi.hoisted(() => ({
  api: { transferOwnership: vi.fn(), deleteOrganization: vi.fn() },
  team: { value: {} as Record<string, unknown> },
  me: { roles: [] as { name: string; isSystem: boolean }[] },
  session: { hydrate: vi.fn(), renew: vi.fn() },
  navigate: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('@/shared/api/organization-api.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...api,
}));
vi.mock('@/shared/hooks/useTeam/index.ts', () => ({ useTeam: () => team.value }));
vi.mock('@/shared/hooks/useMeContext/index.ts', () => ({
  useMeContext: () => ({ data: { myRoles: me.roles } }),
}));
vi.mock('@/shared/tenancy/session-context.ts', () => ({
  hydrateSessionContext: session.hydrate,
}));
vi.mock('@/shared/tenancy/switch.ts', () => ({
  renewSessionAfterLeaving: session.renew,
}));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useNavigate: () => navigate,
}));
vi.mock('@/shared/notify/index.ts', () => ({ notify: toast }));
vi.mock('@/shared/components/StepUpDialog/StepUpDialog.tsx', () => ({
  StepUpDialog: ({ onVerified }: { onVerified: (factor: string) => void }) => (
    <button
      type="button"
      data-testid="step-up-pass"
      onClick={() => onVerified('password')}
    >
      pass
    </button>
  ),
}));

import { OrganizationOwnershipSection } from './OrganizationOwnershipSection.tsx';

const CLINIC = 'Smile Dental';
const person = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  membershipId: `mem_${id}`,
  userId: `usr_${id}`,
  name,
  email: `${id}@smile.test`,
  status: 'active',
  isOwner: false,
  ...extra,
});
const refusal = (reason: string) =>
  new HttpError('Forbidden', 403, '/x', 'POST', {
    error: { type: 'request_error', code: 'forbidden', reason },
  });

beforeEach(() => {
  vi.resetAllMocks();
  for (const mock of [
    api.transferOwnership,
    api.deleteOrganization,
    session.hydrate,
    session.renew,
  ]) {
    mock.mockReset().mockResolvedValue(undefined);
  }
  me.roles = [{ name: 'Owner', isSystem: true }];
  team.value = {
    members: [
      person('me', 'Olive Owner', { isOwner: true }),
      person('asha', 'Asha Rao'),
      person('invited', 'Ian Invited', { status: 'invited' }),
      person('away', 'Sam Suspended', { status: 'suspended' }),
    ],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  };
  useOrganizationStore.setState({ organizationId: 'org_1', organizationType: 'TEAM' });
});

/** Renders the section and waits for the page around it: the test router mounts it a tick later. */
async function show() {
  const view = renderWithProviders(
    <main data-testid="page">
      <OrganizationOwnershipSection clinic={CLINIC} />
    </main>,
  );
  await screen.findByTestId('page');
  return view;
}

describe('OrganizationOwnershipSection', () => {
  it('has no accessibility violations', async () => {
    const { container } = await show();
    expect(await axe(container)).toHaveNoViolations();
  });

  it.each([
    ['an Admin', () => (me.roles = [{ name: 'Admin', isSystem: true }])],
    [
      'a custom role called Owner',
      () => (me.roles = [{ name: 'Owner', isSystem: false }]),
    ],
    [
      'a personal workspace',
      () => useOrganizationStore.setState({ organizationType: 'PERSONAL' }),
    ],
  ])('shows nothing to %s', async (_label, arrange) => {
    arrange();
    await show();
    expect(screen.queryByTestId('org-transfer')).not.toBeInTheDocument();
    expect(screen.queryByTestId('org-delete')).not.toBeInTheDocument();
  });

  describe('transfer', () => {
    it('offers active members only, never the owner', async () => {
      await show();
      expect(screen.getAllByRole('radio')).toHaveLength(1);
      expect(screen.getByTestId('org-transfer-pick-mem_asha')).toBeInTheDocument();
      expect(screen.getByTestId('org-transfer-open')).toBeDisabled();
    });

    it('says when nobody can take over', async () => {
      team.value = { ...team.value, members: [] };
      await show();
      expect(screen.getByTestId('org-transfer-empty')).toBeInTheDocument();
      expect(screen.queryByTestId('org-transfer-open')).not.toBeInTheDocument();
    });

    it('waits for the clinic’s name, then hands it over and reads the session again', async () => {
      const user = userEvent.setup();
      await show();
      await user.click(screen.getByTestId('org-transfer-pick-mem_asha'));
      await user.click(screen.getByTestId('org-transfer-open'));
      expect(screen.getByTestId('org-transfer-confirm')).toBeDisabled();
      await user.type(screen.getByTestId('org-transfer-typed'), 'Smile');
      expect(screen.getByTestId('org-transfer-confirm')).toBeDisabled();
      await user.type(screen.getByTestId('org-transfer-typed'), ' Dental');
      await user.click(screen.getByTestId('org-transfer-confirm'));

      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledWith('Asha Rao is now the owner'),
      );
      expect(api.transferOwnership).toHaveBeenCalledWith('usr_asha');
      expect(session.hydrate).toHaveBeenCalledOnce();
    });

    it('still reports the transfer when the session cannot be read again', async () => {
      session.hydrate.mockRejectedValue(new Error('offline'));
      const user = userEvent.setup();
      await show();
      await user.click(screen.getByTestId('org-transfer-pick-mem_asha'));
      await user.click(screen.getByTestId('org-transfer-open'));
      await user.type(screen.getByTestId('org-transfer-typed'), CLINIC);
      await user.click(screen.getByTestId('org-transfer-confirm'));

      await waitFor(() => expect(toast.success).toHaveBeenCalled());
      expect(toast.error).not.toHaveBeenCalled();
    });

    it('asks to confirm it is you, then runs the transfer again', async () => {
      api.transferOwnership.mockRejectedValueOnce(refusal('recent_step_up_required'));
      const user = userEvent.setup();
      await show();
      await user.click(screen.getByTestId('org-transfer-pick-mem_asha'));
      await user.click(screen.getByTestId('org-transfer-open'));
      await user.type(screen.getByTestId('org-transfer-typed'), CLINIC);
      await user.click(screen.getByTestId('org-transfer-confirm'));
      await user.click(await screen.findByTestId('step-up-pass'));

      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledWith('Asha Rao is now the owner'),
      );
      expect(api.transferOwnership).toHaveBeenCalledTimes(2);
    });
  });

  describe('delete', () => {
    async function openDelete() {
      const user = userEvent.setup();
      await show();
      await user.click(screen.getByTestId('org-delete-open'));
      expect(screen.getByTestId('org-delete-confirm')).toBeDisabled();
      await user.type(screen.getByTestId('org-delete-typed'), CLINIC);
      return user;
    }

    it('deletes, moves the session on and leaves for the home page', async () => {
      const user = await openDelete();
      await user.click(screen.getByTestId('org-delete-confirm'));

      await waitFor(() =>
        expect(navigate).toHaveBeenCalledWith({ to: '/', replace: true }),
      );
      expect(api.deleteOrganization).toHaveBeenCalledOnce();
      expect(session.renew.mock.invocationCallOrder[0]).toBeLessThan(
        navigate.mock.invocationCallOrder[0] ?? 0,
      );
    });

    it('keeps the confirm open and goes nowhere when it is refused', async () => {
      api.deleteOrganization.mockRejectedValue(refusal('owner_only'));
      const user = await openDelete();
      await user.click(screen.getByTestId('org-delete-confirm'));

      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      expect(screen.getByTestId('org-delete-dialog')).toBeInTheDocument();
      expect(session.renew).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    });
  });
});
