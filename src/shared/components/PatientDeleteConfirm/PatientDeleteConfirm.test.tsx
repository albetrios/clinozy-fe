import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as PatientPackagesApiModule from '@/shared/api/app/patient-packages-api.ts';
import { listPatientBoughtOfferings } from '@/shared/api/app/patient-packages-api.ts';
import type { PatientPurchaseRow } from '@/shared/api/app/patient-packages-contracts.ts';
import type * as PatientsApiModule from '@/shared/api/app/patients-api.ts';
import { deletePatient, restorePatient } from '@/shared/api/app/patients-api.ts';
import type { ViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { patientRecord, TEST_PATIENT_ID } from '@/tests/utils/patient-doubles.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

import { PatientDeleteConfirm } from './PatientDeleteConfirm.tsx';

const viewport = vi.hoisted(() => ({ tier: 'desktop' as ViewportTier }));
vi.mock('@/shared/hooks/useViewportTier/index.ts', () => ({
  useViewportTier: () => viewport.tier,
  readViewportTier: () => viewport.tier,
}));

const { notifyMock } = vi.hoisted(() => ({
  notifyMock: { success: vi.fn(), error: vi.fn(), info: vi.fn(), undo: vi.fn() },
}));
vi.mock('@/shared/notify/index.ts', () => ({ notify: notifyMock }));

/** Whether Dharti's file is live on the server double — a delete takes it, a restore brings it back. */
const server = vi.hoisted(() => ({ live: true }));
vi.mock('@/shared/api/app/patients-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof PatientsApiModule>()),
  deletePatient: vi.fn(async () => {
    server.live = false;
  }),
  restorePatient: vi.fn(async (patientId: string) => {
    server.live = true;
    return patientRecord({ id: patientId });
  }),
}));

vi.mock('@/shared/api/app/patient-packages-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof PatientPackagesApiModule>()),
  listPatientBoughtOfferings: vi.fn(),
}));

/** Something Dharti bought: a pack of 4, none used. */
const bought = (row: Partial<PatientPurchaseRow> = {}): PatientPurchaseRow => ({
  id: 'poff_peel',
  offeringId: 'off_peel',
  name: 'Peel pack',
  sessionsTotal: 4,
  sessionsUsed: 0,
  sessionsLeft: 4,
  status: 'active',
  validUntil: null,
  invoiceId: 'inv_peel',
  createdAt: '2026-12-01T04:30:00Z',
  updatedAt: '2026-12-01T04:30:00Z',
  isPackage: true,
  ...row,
});

const DHARTI = TEST_PATIENT_ID;
const isLive = () => server.live;

beforeEach(() => {
  viewport.tier = 'desktop';
  server.live = true;
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  vi.mocked(deletePatient).mockClear();
  vi.mocked(restorePatient).mockClear();
  vi.mocked(listPatientBoughtOfferings).mockReset().mockResolvedValue([]);
  signInTestMember();
});
afterEach(() => {
  useOrganizationStore.getState().clearOrganization();
});

describe('PatientDeleteConfirm', () => {
  it('asks with the patient in a pill, removes them with the reason, and offers Undo', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onDeleted = vi.fn();
    renderWithProviders(
      <PatientDeleteConfirm
        patient={{ id: DHARTI, name: 'Dharti Galani' }}
        onClose={onClose}
        onDeleted={onDeleted}
      />,
    );
    const dialog = await screen.findByTestId('confirm-dialog');
    expect(within(dialog).getByText('Delete this patient?')).toBeInTheDocument();
    expect(within(dialog).getByTestId('confirm-record')).toHaveTextContent(
      'Dharti Galani',
    );
    expect(await axeForDialog(dialog)).toHaveNoViolations();

    await user.click(within(dialog).getByTestId('confirm-reason-not-needed'));
    await user.click(within(dialog).getByTestId('confirm-accept'));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalled();
    expect(deletePatient).toHaveBeenCalledWith({
      patientId: DHARTI,
      reason: 'not_needed',
      note: null,
    });
    expect(isLive()).toBe(false);
  });

  it('restores the patient from the toast’s Undo', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <PatientDeleteConfirm
        patient={{ id: DHARTI, name: 'Dharti Galani' }}
        onClose={vi.fn()}
      />,
    );
    const dialog = await screen.findByTestId('confirm-dialog');
    await user.click(within(dialog).getByTestId('confirm-reason-duplicate'));
    await user.click(within(dialog).getByTestId('confirm-accept'));
    await waitFor(() => expect(notifyMock.undo).toHaveBeenCalledTimes(1));
    expect(notifyMock.undo).toHaveBeenCalledWith('Dharti Galani removed', {
      onUndo: expect.any(Function),
    });
    expect(isLive()).toBe(false);
    const [, { onUndo }] = notifyMock.undo.mock.calls[0] as [
      string,
      { onUndo: () => void },
    ];
    onUndo();
    await waitFor(() => expect(isLive()).toBe(true));
    expect(restorePatient).toHaveBeenCalledWith(DHARTI, expect.any(String));
  });

  it('reads "Delete this record?" from the file, the drawer’s summary in the pill', async () => {
    renderWithProviders(
      <PatientDeleteConfirm
        fromFile
        patient={{
          id: DHARTI,
          name: 'Dharti Galani',
          record: 'Dharti Galani · Aesthetic · +91 82006 03212',
        }}
        onClose={vi.fn()}
      />,
    );
    const dialog = await screen.findByTestId('confirm-dialog');
    expect(within(dialog).getByText('Delete this record?')).toBeInTheDocument();
    expect(within(dialog).getByTestId('confirm-record')).toHaveTextContent(
      'Dharti Galani · Aesthetic · +91 82006 03212',
    );
  });

  it('keeps the patient on "Keep it"', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(
      <PatientDeleteConfirm
        patient={{ id: DHARTI, name: 'Dharti Galani' }}
        onClose={onClose}
      />,
    );
    await user.click(await screen.findByTestId('confirm-cancel'));
    expect(onClose).toHaveBeenCalled();
    expect(deletePatient).not.toHaveBeenCalled();
    expect(isLive()).toBe(true);
  });

  describe('the sessions they bought and have not used (bug 20)', () => {
    const open = async () => {
      renderWithProviders(
        <PatientDeleteConfirm
          patient={{ id: DHARTI, name: 'Dharti Galani' }}
          onClose={vi.fn()}
        />,
      );
      return screen.findByTestId('confirm-dialog');
    };

    it('says how many are left, on packages and single treatments, before the delete', async () => {
      vi.mocked(listPatientBoughtOfferings).mockResolvedValue([
        bought(),
        bought({ id: 'poff_one', isPackage: false, sessionsTotal: 1, sessionsLeft: 1 }),
        bought({ id: 'poff_done', status: 'used_up', sessionsLeft: 0 }),
        bought({ id: 'poff_late', status: 'expired', sessionsLeft: 3 }),
      ]);
      const dialog = await open();
      await waitFor(() =>
        expect(within(dialog).getByTestId('confirm-warning')).toHaveTextContent(
          '5 sessions they bought are not used yet. They stay with the person',
        ),
      );
      expect(listPatientBoughtOfferings).toHaveBeenCalledWith(DHARTI);
      expect(await axeForDialog(dialog)).toHaveNoViolations();
    });

    it('speaks of one session as one', async () => {
      vi.mocked(listPatientBoughtOfferings).mockResolvedValue([
        bought({ sessionsUsed: 3, sessionsLeft: 1 }),
      ]);
      const dialog = await open();
      await waitFor(() =>
        expect(within(dialog).getByTestId('confirm-warning')).toHaveTextContent(
          '1 session they bought is not used yet.',
        ),
      );
    });

    it('adds nothing when all are used', async () => {
      vi.mocked(listPatientBoughtOfferings).mockResolvedValue([
        bought({ status: 'used_up', sessionsUsed: 4, sessionsLeft: 0 }),
      ]);
      const dialog = await open();
      await waitFor(() => expect(listPatientBoughtOfferings).toHaveBeenCalled());
      expect(within(dialog).getByTestId('confirm-warning')).toBeEmptyDOMElement();
    });

    it('forgets one patient’s sessions for the next', async () => {
      const user = userEvent.setup();
      vi.mocked(listPatientBoughtOfferings).mockImplementation(async (patientId) =>
        patientId === DHARTI ? [bought()] : [],
      );
      function TwoPatients() {
        const [second, setSecond] = useState(false);
        return (
          <PatientDeleteConfirm
            patient={
              second
                ? { id: 'pat_none00000000000000000', name: 'Nisha Rao' }
                : { id: DHARTI, name: 'Dharti Galani' }
            }
            onClose={() => setSecond(true)}
          />
        );
      }
      renderWithProviders(<TwoPatients />);
      const warning = await screen.findByTestId('confirm-warning');
      await waitFor(() => expect(warning).toHaveTextContent('4 sessions'));
      await user.click(screen.getByTestId('confirm-cancel'));
      await waitFor(() =>
        expect(screen.getByTestId('confirm-record')).toHaveTextContent('Nisha Rao'),
      );
      expect(screen.getByTestId('confirm-warning')).toBeEmptyDOMElement();
      await waitFor(() =>
        expect(listPatientBoughtOfferings).toHaveBeenLastCalledWith(
          'pat_none00000000000000000',
        ),
      );
      expect(screen.getByTestId('confirm-warning')).toBeEmptyDOMElement();
    });

    it('says it could not check when the read fails, without a toast, and still deletes', async () => {
      const user = userEvent.setup();
      vi.mocked(listPatientBoughtOfferings).mockRejectedValue(new Error('offline'));
      const dialog = await open();
      await waitFor(
        () =>
          expect(within(dialog).getByTestId('confirm-warning')).toHaveTextContent(
            'Couldn’t check for unused sessions.',
          ),
        { timeout: 5000 },
      );
      expect(notifyMock.error).not.toHaveBeenCalled();
      await user.click(within(dialog).getByTestId('confirm-reason-not-needed'));
      await user.click(within(dialog).getByTestId('confirm-accept'));
      await waitFor(() => expect(isLive()).toBe(false));
    });
  });

  it('is closed while no patient is set', async () => {
    const { router } = renderWithProviders(
      <PatientDeleteConfirm patient={null} onClose={vi.fn()} />,
    );
    await router.load();
    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
  });
});
