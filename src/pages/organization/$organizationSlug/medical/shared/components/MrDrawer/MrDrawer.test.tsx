import { screen, waitFor, within } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../medical-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchMedicalRep: vi.fn(),
  fetchAllManufacturers: vi.fn(),
  fetchAllSuppliers: vi.fn(),
  fetchAllMedicalReps: vi.fn(),
}));
vi.mock('../../medical-records-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createMedicalRep: vi.fn(),
  updateMedicalRep: vi.fn(),
}));
import type { ViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { manufacturerRow, mrRow } from '@/tests/utils/medical-doubles.ts';

import {
  renderMedicalDrawer,
  resetMedicalRoutes,
} from '../../../__tests__/integration/medical-test-router.tsx';
import {
  pressToastAction,
  staleRefusal,
} from '../../../__tests__/integration/stale-save-doubles.ts';
import {
  fetchAllManufacturers,
  fetchAllMedicalReps,
  fetchAllSuppliers,
  fetchMedicalRep,
} from '../../medical-api.ts';
import { createMedicalRep, updateMedicalRep } from '../../medical-records-api.ts';
import { MrDrawer } from './MrDrawer.tsx';

const viewport = vi.hoisted(() => ({ tier: 'desktop' as ViewportTier }));
vi.mock('@/shared/hooks/useViewportTier/index.ts', () => ({
  useViewportTier: () => viewport.tier,
  readViewportTier: () => viewport.tier,
}));

const { notifyMock } = vi.hoisted(() => ({
  notifyMock: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    undo: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock('@/shared/notify/index.ts', () => ({
  notify: notifyMock,
  TOAST_DURATION_MS: { default: 5200, error: 9000, undo: 10_000 },
}));

const D = 'rep-drawer';
const setup = () =>
  userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });

beforeEach(() => {
  vi.resetAllMocks();
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  signInTestMember();
  vi.mocked(fetchAllManufacturers).mockResolvedValue([manufacturerRow()]);
  vi.mocked(fetchAllSuppliers).mockResolvedValue([]);
  vi.mocked(fetchAllMedicalReps).mockResolvedValue([]);
});
afterEach(() => {
  resetMedicalRoutes();
  useOrganizationStore.getState().clearOrganization();
});

describe('MrDrawer (medical.md:224–237)', () => {
  it('adds an MR: "Add a name" when empty, then "MR saved"', async () => {
    const user = setup();
    const onClose = vi.fn();
    vi.mocked(createMedicalRep).mockResolvedValue(mrRow({ name: 'Ravi' }));
    renderMedicalDrawer(<MrDrawer mode="create" open onClose={onClose} />);
    const drawer = await screen.findByTestId(D);
    expect(within(drawer).getByTestId(`${D}-title`)).toHaveTextContent('New MR');
    expect(drawer).toHaveTextContent('Medical representative');
    await user.click(within(drawer).getByTestId(`${D}-save`));
    expect(notifyMock.warning).toHaveBeenCalledWith('Add a name');

    await user.type(within(drawer).getByTestId(`${D}-name`), 'Ravi');
    await user.type(within(drawer).getByTestId(`${D}-phone`), '9876543210');
    expect(await axeForDialog(drawer)).toHaveNoViolations();
    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(notifyMock.success).toHaveBeenCalledWith('MR saved');
    expect(createMedicalRep).toHaveBeenCalledWith({
      input: {
        name: 'Ravi',
        phone: '+919876543210',
        nextVisitOn: null,
        manufacturerIds: [],
      },
      idempotencyKey: expect.any(String),
    });
  });

  // QA-03 (same pattern): the MR step read "Complete" over a phone the save refuses.
  it('flags the MR step once left with a phone the save would refuse — never done', async () => {
    const user = setup();
    renderMedicalDrawer(<MrDrawer mode="create" open onClose={vi.fn()} />);
    const drawer = await screen.findByTestId(D);
    await user.type(within(drawer).getByTestId(`${D}-name`), 'Ravi');
    await user.type(within(drawer).getByTestId(`${D}-phone`), '98765');
    await user.click(within(drawer).getByTestId(`${D}-step-represents-trigger`));
    expect(within(drawer).getByTestId(`${D}-step-mr`)).toHaveAttribute(
      'data-status',
      'missing',
    );
    expect(within(drawer).getByTestId(`${D}-step-mr-trigger`)).toHaveTextContent(
      'Enter a 10-digit mobile',
    );
    expect(createMedicalRep).not.toHaveBeenCalled();
  });

  it('edits an MR against the record it read and offers Delete to an admin', async () => {
    const user = setup();
    const onClose = vi.fn();
    const mr = mrRow();
    vi.mocked(updateMedicalRep).mockResolvedValue(mrRow({ name: 'Rahul Mehta S' }));
    renderMedicalDrawer(<MrDrawer mode="edit" mr={mr} open onClose={onClose} />);
    const drawer = await screen.findByTestId(D);
    expect(within(drawer).getByTestId(`${D}-title`)).toHaveTextContent('Edit MR');
    expect(within(drawer).getByTestId(`${D}-delete`)).toBeInTheDocument();
    expect(within(drawer).getByTestId(`${D}-save`)).toHaveTextContent('Save changes');

    const name = within(drawer).getByTestId(`${D}-name`);
    await user.clear(name);
    await user.click(name);
    await user.paste('Rahul Mehta S');
    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(updateMedicalRep).toHaveBeenCalledWith({
      record: mr,
      input: expect.objectContaining({ name: 'Rahul Mehta S' }),
      idempotencyKey: expect.any(String),
    });
  });

  it('a stale save offers Reload: the MR as saved shows, and the next save is guarded by it', async () => {
    const user = setup();
    const onClose = vi.fn();
    const mr = mrRow();
    const fresh = mrRow({
      name: 'Rahul M Mehta',
      phone: '+919825044120',
      updatedAt: '2026-10-10T07:30:00.000Z',
    });
    vi.mocked(updateMedicalRep).mockRejectedValueOnce(staleRefusal());
    vi.mocked(updateMedicalRep).mockResolvedValueOnce(fresh);
    vi.mocked(fetchMedicalRep).mockResolvedValue(fresh);
    renderMedicalDrawer(<MrDrawer mode="edit" mr={mr} open onClose={onClose} />);
    const drawer = await screen.findByTestId(D);
    const name = within(drawer).getByTestId(`${D}-name`);
    await user.type(name, ' S');
    await user.click(within(drawer).getByTestId(`${D}-save`));

    await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
    expect(onClose).not.toHaveBeenCalled();
    expect(await pressToastAction(notifyMock.error)).toBe('Reload');
    expect(fetchMedicalRep).toHaveBeenCalledWith(mr.id);
    await waitFor(() => expect(name).toHaveValue('Rahul M Mehta'));
    expect(within(drawer).getByTestId(`${D}-phone`)).toHaveValue('98250 44120');

    await user.type(name, ' S');
    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(updateMedicalRep).toHaveBeenLastCalledWith({
      record: fresh,
      input: expect.objectContaining({
        name: 'Rahul M Mehta S',
        phone: '+919825044120',
      }),
      idempotencyKey: expect.any(String),
    });
  });

  it('a Pharmacist edits but sees no Delete', async () => {
    renderMedicalDrawer(<MrDrawer mode="edit" mr={mrRow()} open onClose={vi.fn()} />, {
      role: 'pharmacist',
    });
    const drawer = await screen.findByTestId(D);
    expect(within(drawer).getByTestId(`${D}-save`)).toBeInTheDocument();
    expect(within(drawer).queryByTestId(`${D}-delete`)).not.toBeInTheDocument();
  });

  it('stacked: "Back" · "Add MR", the new MR handed back', async () => {
    const user = setup();
    const onSaved = vi.fn();
    vi.mocked(createMedicalRep).mockResolvedValue(mrRow({ name: 'Ravi' }));
    renderMedicalDrawer(
      <MrDrawer
        mode="create"
        prefill={{ name: 'Ravi' }}
        open
        onClose={vi.fn()}
        stacked
        onSaved={onSaved}
        testId={`${D}-stacked`}
      />,
    );
    const drawer = await screen.findByTestId(`${D}-stacked`);
    expect(within(drawer).getByTestId(`${D}-stacked-dismiss`)).toHaveTextContent('Back');
    await user.click(within(drawer).getByTestId(`${D}-stacked-save`));
    await waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ name: 'Ravi' })),
    );
  });

  it('shows the shell while a deep-linked MR loads', async () => {
    renderMedicalDrawer(<MrDrawer mode="edit" mr={undefined} open onClose={vi.fn()} />);
    expect(await screen.findByTestId(`${D}-skeleton`)).toBeInTheDocument();
  });
});
