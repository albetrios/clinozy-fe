import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { saveRemovalNote } from '@/shared/hooks/useDeferredRowRemoval/removal-notes.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

import { useUnfinishedRemovals } from './useUnfinishedRemovals.ts';

const resume = vi.hoisted(() => ({ resumeRemovals: vi.fn() }));
vi.mock('@/shared/hooks/useDeferredRowRemoval/resume-removals.ts', () => resume);

const session = vi.hoisted(() => ({ renew: vi.fn() }));
vi.mock('@/shared/tenancy/switch.ts', () => ({
  renewSessionAfterLeaving: session.renew,
}));

const me = vi.hoisted(() => ({ data: undefined as unknown }));
vi.mock('@/shared/hooks/useMeContext/index.ts', () => ({ useMeContext: () => me }));

const HERE = { organizationId: 'org_one', userId: 'usr_riya' };

function Shell() {
  useUnfinishedRemovals();
  return <p>shell</p>;
}
async function renderShell() {
  const view = renderWithProviders(<Shell />);
  await screen.findByText('shell');
  return view;
}

const note = (organizationId: string) =>
  saveRemovalNote({
    ...HERE,
    organizationId,
    id: 'mem_a',
    kind: 'leave',
    reason: 'not_needed',
    at: Date.now(),
  });

beforeEach(() => {
  localStorage.clear();
  resume.resumeRemovals.mockReset().mockResolvedValue(undefined);
  session.renew.mockReset().mockResolvedValue(true);
  me.data = {
    user: { id: HERE.userId },
    activeOrganization: { id: HERE.organizationId },
  };
});

describe('useUnfinishedRemovals', () => {
  it('finishes what this person left unanswered in this clinic', async () => {
    note(HERE.organizationId);
    await renderShell();
    await waitFor(() =>
      expect(resume.resumeRemovals).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining(HERE),
      ),
    );
  });

  it('loads nothing without a note for this clinic, or before it is known', async () => {
    note('org_two');
    const { unmount } = await renderShell();
    unmount();
    note(HERE.organizationId);
    me.data = undefined;
    await renderShell();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(resume.resumeRemovals).not.toHaveBeenCalled();
  });

  it.each([
    ['moves on to the clinics after a finished leave', true, '/organization'],
    ['stays put when a switch had taken over', false, '/'],
  ])('%s', async (_case, hasMovedOn, path) => {
    session.renew.mockResolvedValue(hasMovedOn);
    note(HERE.organizationId);
    const { router } = await renderShell();
    await waitFor(() => expect(resume.resumeRemovals).toHaveBeenCalled());
    const [{ onLeft }] = resume.resumeRemovals.mock.calls[0] as [
      { onLeft: () => Promise<void> },
    ];
    await onLeft();
    expect(session.renew).toHaveBeenCalledWith(HERE.organizationId);
    expect(router.state.location.pathname).toBe(path);
  });
});
