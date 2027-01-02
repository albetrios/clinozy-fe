import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { TeamMember } from '@/shared/api/app/users-contracts.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

import { UserLeaveConfirm } from './UserLeaveConfirm.tsx';

const scheduled = vi.hoisted(() => ({ schedule: vi.fn() }));
vi.mock('@/shared/hooks/useDeferredRowRemoval/index.ts', () => ({
  useDeferredRowRemoval: () => scheduled.schedule,
}));

vi.mock('@/shared/hooks/useMeContext/index.ts', () => ({
  useMeContext: () => ({ data: { activeOrganization: { name: 'Cresence Skin' } } }),
}));

/** You, on your own row — an Admin, not the owner. */
const SELF = {
  membershipId: 'mbr_riya',
  name: 'Riya Shah',
  isSelf: true,
  isOwner: false,
} as TeamMember;

beforeEach(() => {
  scheduled.schedule.mockReset();
  useOrganizationStore.setState({ organizationId: 'org_left' });
});

describe('UserLeaveConfirm (the Users page’s Leave clinic)', () => {
  it('asks nothing while no row is picked', () => {
    renderWithProviders(<UserLeaveConfirm member={null} onClose={vi.fn()} />);
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument();
  });

  it('leaves with your own row’s membership, then says so', async () => {
    const user = userEvent.setup();
    const onScheduled = vi.fn();
    renderWithProviders(
      <UserLeaveConfirm member={SELF} onClose={vi.fn()} onScheduled={onScheduled} />,
    );
    const dialog = await screen.findByTestId('confirm-dialog');
    expect(within(dialog).getByText('Leave Cresence Skin?')).toBeInTheDocument();
    await user.click(within(dialog).getByTestId('confirm-accept'));
    await waitFor(() => expect(scheduled.schedule).toHaveBeenCalledTimes(1));
    expect(scheduled.schedule.mock.calls[0]?.[0]).toMatchObject({
      id: 'mbr_riya',
      kind: 'leave',
    });
    expect(onScheduled).toHaveBeenCalled();
  });

  it('closes on "Stay"', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(<UserLeaveConfirm member={SELF} onClose={onClose} />);
    await user.click(await screen.findByRole('button', { name: 'Stay' }));
    expect(onClose).toHaveBeenCalled();
    expect(scheduled.schedule).not.toHaveBeenCalled();
  });
});
