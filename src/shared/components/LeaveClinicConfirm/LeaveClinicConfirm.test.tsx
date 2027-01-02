import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

import { LeaveClinicConfirm } from './LeaveClinicConfirm.tsx';

const scheduled = vi.hoisted(() => ({ schedule: vi.fn() }));
vi.mock('@/shared/hooks/useDeferredRowRemoval/index.ts', () => ({
  useDeferredRowRemoval: () => scheduled.schedule,
}));

const session = vi.hoisted(() => ({ renew: vi.fn() }));
vi.mock('@/shared/tenancy/switch.ts', () => ({
  renewSessionAfterLeaving: session.renew,
}));

const me = vi.hoisted(() => ({ name: 'Cresence Skin' as string | undefined }));
vi.mock('@/shared/hooks/useMeContext/index.ts', () => ({
  useMeContext: () => ({ data: { activeOrganization: { name: me.name } } }),
}));

/** Your own membership — a member, not the owner. */
const SELF = 'mbr_riya';

/** The scheduled leave's input. */
function scheduledInput() {
  const [input] = scheduled.schedule.mock.calls[0] as [
    {
      id: string;
      pendingMessage: string;
      committedMessage: string;
      delayMs: number;
      afterRemoved: (isCurrent: () => boolean) => Promise<void>;
    },
  ];
  return input;
}

beforeEach(() => {
  scheduled.schedule.mockReset();
  session.renew.mockReset().mockResolvedValue(true);
  useOrganizationStore.setState({ organizationId: 'org_left' });
  me.name = 'Cresence Skin';
});

describe('LeaveClinicConfirm (D17 — Settings’ self-removal)', () => {
  it('asks "Leave <clinic>?" with what you lose, and "Stay"', async () => {
    renderWithProviders(
      <LeaveClinicConfirm membershipId={SELF} open onOpenChange={vi.fn()} />,
    );
    const dialog = await screen.findByTestId('confirm-dialog');
    expect(within(dialog).getByText('Leave Cresence Skin?')).toBeInTheDocument();
    expect(dialog).toHaveTextContent(
      'You’ll lose access to Cresence Skin — its rooms, records and team — and go back to your clinics.',
    );
    expect(within(dialog).getByRole('button', { name: 'Stay' })).toBeInTheDocument();
    expect(await axeForDialog(dialog)).toHaveNoViolations();
  });

  it('leaves behind a 10s Undo, then lands on your clinics', async () => {
    const user = userEvent.setup();
    const onScheduled = vi.fn();
    const { router } = renderWithProviders(
      <LeaveClinicConfirm
        membershipId={SELF}
        open
        onOpenChange={vi.fn()}
        onScheduled={onScheduled}
      />,
    );
    const dialog = await screen.findByTestId('confirm-dialog');
    await user.click(within(dialog).getByTestId('confirm-accept'));
    await waitFor(() => expect(scheduled.schedule).toHaveBeenCalledTimes(1));
    expect(onScheduled).toHaveBeenCalled();
    const input = scheduledInput();
    expect(input).toMatchObject({
      id: 'mbr_riya',
      kind: 'leave',
      pendingMessage: 'Leaving Cresence Skin…',
      committedMessage: 'You left Cresence Skin',
      delayMs: 10_000,
    });
    expect(session.renew).not.toHaveBeenCalled();

    await input.afterRemoved(() => true);
    expect(session.renew).toHaveBeenCalledExactlyOnceWith('org_left');
    expect(router.state.location.pathname).toBe('/organization');
  });

  it.each([
    ['had switched clinic before the leave landed', false, true],
    ['switched clinic while the session moved on', true, false],
  ])('leaves a person who %s where they are', async (_case, hasMovedOn, isCurrent) => {
    session.renew.mockResolvedValue(hasMovedOn);
    const user = userEvent.setup();
    const { router } = renderWithProviders(
      <LeaveClinicConfirm membershipId={SELF} open onOpenChange={vi.fn()} />,
    );
    const before = router.state.location.pathname;
    await user.click(await screen.findByTestId('confirm-accept'));
    await waitFor(() => expect(scheduled.schedule).toHaveBeenCalledTimes(1));
    await scheduledInput().afterRemoved(() => isCurrent);
    expect(router.state.location.pathname).toBe(before);
  });

  it('stays — and leaves nothing scheduled — on "Stay"', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    renderWithProviders(
      <LeaveClinicConfirm membershipId={SELF} open onOpenChange={onOpenChange} />,
    );
    const dialog = await screen.findByTestId('confirm-dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Stay' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(scheduled.schedule).not.toHaveBeenCalled();
  });

  it('says "this clinic" while the clinic’s name is unknown', async () => {
    me.name = undefined;
    renderWithProviders(
      <LeaveClinicConfirm membershipId={SELF} open onOpenChange={vi.fn()} />,
    );
    const dialog = await screen.findByTestId('confirm-dialog');
    expect(within(dialog).getByText('Leave this clinic?')).toBeInTheDocument();
  });

  it('starts one removal on a double click of "Leave clinic"', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <LeaveClinicConfirm membershipId={SELF} open onOpenChange={vi.fn()} />,
    );
    await user.dblClick(await screen.findByTestId('confirm-accept'));
    await waitFor(() => expect(scheduled.schedule).toHaveBeenCalled());
    expect(scheduled.schedule).toHaveBeenCalledTimes(1);
  });

  it('asks nothing without a membership to leave', () => {
    renderWithProviders(
      <LeaveClinicConfirm membershipId={null} open onOpenChange={vi.fn()} />,
    );
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument();
  });
});
