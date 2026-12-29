import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { TeamMember } from '@/shared/api/app/users-contracts.ts';
import type { AuthUser } from '@/shared/auth/types.ts';
import type { ViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

import { UserDeleteConfirm } from './UserDeleteConfirm.tsx';

const viewport = vi.hoisted(() => ({ tier: 'desktop' as ViewportTier }));
vi.mock('@/shared/hooks/useViewportTier/index.ts', () => ({
  useViewportTier: () => viewport.tier,
  readViewportTier: () => viewport.tier,
}));

const scheduled = vi.hoisted(() => ({ schedule: vi.fn() }));
vi.mock('@/shared/hooks/useDeferredRowRemoval/index.ts', () => ({
  useDeferredRowRemoval: () => scheduled.schedule,
}));

const REENAL = 'mem_reenal000000000000000';

function teamMember(overrides: Partial<TeamMember> = {}): TeamMember {
  return {
    membershipId: REENAL,
    userId: 'usr_reenal',
    email: 'reenal@cresence.skin',
    status: 'active',
    invitation: null,
    joinedAt: '2026-09-01T10:00:00.000Z',
    createdAt: '2026-09-01T10:00:00.000Z',
    updatedAt: '2026-09-01T10:00:00.000Z',
    isOwner: false,
    isSelf: false,
    name: 'Dr. Reenal Chaniyara',
    initials: 'RC',
    tone: 'lav',
    roleIds: ['rol_doctor000000000000000'],
    seq: 11,
    phone: null,
    branchIds: [],
    workingDays: ['mon'],
    startsAt: '10:00',
    endsAt: '19:00',
    commissionPercent: 0,
    ...overrides,
  };
}

beforeEach(() => {
  scheduled.schedule.mockReset();
  useAuthStore.setState({
    user: { id: 'usr_riya', email: 'riya@cresence.skin', role: 'user' } as AuthUser,
  });
  useOrganizationStore
    .getState()
    .setPermissions(['membership:read', 'membership:delete']);
});

describe('UserDeleteConfirm (users.md:238–252)', () => {
  it('asks "Delete this user?" with the name — or the drawer’s summary — in the pill', async () => {
    renderWithProviders(
      <UserDeleteConfirm
        target={{ member: teamMember(), record: 'Dr. Reenal Chaniyara · Doctor' }}
        onClose={vi.fn()}
      />,
    );
    const dialog = await screen.findByTestId('confirm-dialog');
    expect(within(dialog).getByText('Delete this user?')).toBeInTheDocument();
    expect(within(dialog).getByTestId('confirm-record')).toHaveTextContent(
      'Dr. Reenal Chaniyara · Doctor',
    );
    expect(await axeForDialog(dialog)).toHaveNoViolations();
  });

  it('schedules the removal behind a 10s Undo — the membership, with the reason picked', async () => {
    const user = userEvent.setup();
    const onDeleted = vi.fn();
    renderWithProviders(
      <UserDeleteConfirm
        target={{ member: teamMember() }}
        onClose={vi.fn()}
        onDeleted={onDeleted}
      />,
    );
    const dialog = await screen.findByTestId('confirm-dialog');
    await user.click(within(dialog).getByTestId('confirm-reason-not-needed'));
    await user.click(within(dialog).getByTestId('confirm-accept'));
    await waitFor(() => expect(scheduled.schedule).toHaveBeenCalledTimes(1));
    expect(onDeleted).toHaveBeenCalled();
    expect(scheduled.schedule).toHaveBeenCalledWith({
      id: REENAL,
      kind: 'member',
      reason: 'not_needed',
      note: undefined,
      // Nobody is "removed" before clinozy-be has said so.
      pendingMessage: 'Removing Dr. Reenal Chaniyara…',
      committedMessage: 'Dr. Reenal Chaniyara removed',
      toastId: `remove-user-${REENAL}`,
      delayMs: 10_000,
    });
  });

  it('cancels an invited member’s invitation instead — by the membership', async () => {
    const user = userEvent.setup();
    const invitation = { id: 'inv_1', expiresAt: '2026-10-10T00:00:00.000Z' };
    renderWithProviders(
      <UserDeleteConfirm
        target={{ member: teamMember({ status: 'invited', invitation }) }}
        onClose={vi.fn()}
      />,
    );
    const dialog = await screen.findByTestId('confirm-dialog');
    await user.click(within(dialog).getByTestId('confirm-reason-mistake'));
    await user.click(within(dialog).getByTestId('confirm-accept'));
    await waitFor(() =>
      expect(scheduled.schedule).toHaveBeenCalledWith(
        expect.objectContaining({ id: REENAL, kind: 'invitation' }),
      ),
    );
  });

  it('keeps everyone on "Keep it"', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(
      <UserDeleteConfirm target={{ member: teamMember() }} onClose={onClose} />,
    );
    const dialog = await screen.findByTestId('confirm-dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Keep it' }));
    expect(onClose).toHaveBeenCalled();
    expect(scheduled.schedule).not.toHaveBeenCalled();
  });
});
