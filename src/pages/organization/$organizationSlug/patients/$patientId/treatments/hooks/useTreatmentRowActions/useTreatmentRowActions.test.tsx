import { waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as PatientPackagesApiModule from '@/shared/api/app/patient-packages-api.ts';
import type { PatientPurchaseRow } from '@/shared/api/app/patient-packages-contracts.ts';
import type * as TreatmentsApiModule from '@/shared/api/app/treatments-api.ts';
import { createTreatment } from '@/shared/api/app/treatments-api.ts';
import type { TreatmentRecord } from '@/shared/api/app/treatments-contracts.ts';
import { patientFile } from '@/tests/utils/patient-doubles.ts';

import {
  paidPeel,
  patientPackage,
  seededTreatmentsWorld,
  TEST_PACKAGE_ID,
  treatmentRecord,
  type TreatmentsWorld,
} from '../../__tests__/integration/treatment-doubles.ts';
import {
  renderInTreatments,
  resetTreatments,
} from '../../__tests__/integration/treatments-test-router.tsx';
import {
  type TreatmentRowAccess,
  useTreatmentRowActions,
} from './useTreatmentRowActions.ts';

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
vi.mock('@/shared/notify/index.ts', () => ({ notify: notifyMock }));

const world = vi.hoisted(() => ({}) as TreatmentsWorld);
vi.mock('@/shared/api/app/treatments-api.ts', async (importOriginal) => {
  const { treatmentsApiDouble } =
    await import('../../__tests__/integration/treatment-doubles.ts');
  return {
    ...(await importOriginal<typeof TreatmentsApiModule>()),
    ...treatmentsApiDouble(world),
  };
});

vi.mock('@/shared/api/app/offerings-api.ts', async (importOriginal) => {
  const { offeringRecord } = await import('@/tests/utils/offering-doubles.ts');
  return {
    ...(await importOriginal<object>()),
    fetchAllOfferings: vi.fn(async () => [
      offeringRecord({ id: 'off_lhr00000000000000000', isActive: true }),
    ]),
  };
});
vi.mock('@/shared/api/app/patient-packages-api.ts', async (importOriginal) => {
  const { packagesApiDouble } =
    await import('../../__tests__/integration/treatment-doubles.ts');
  return {
    ...(await importOriginal<typeof PatientPackagesApiModule>()),
    ...packagesApiDouble(world),
  };
});

/** Each render's hook result, the latest last. */
const captured: ReturnType<typeof useTreatmentRowActions>[] = [];
const latest = () => captured.at(-1);
const onReverse = vi.fn();

function Probe(access: TreatmentRowAccess) {
  captured.push(useTreatmentRowActions({ ...access, onReverse }));
  return null;
}

const LHR = treatmentRecord();
const FILE = patientFile();
const EVERYTHING: TreatmentRowAccess = {
  canCreate: true,
  canUpdate: true,
  canCheckIn: true,
};

beforeEach(() => {
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  onReverse.mockReset();
  captured.length = 0;
  Object.assign(world, seededTreatmentsWorld());
});
afterEach(() => resetTreatments());

async function actionsFor(
  access: TreatmentRowAccess,
  treatment: TreatmentRecord = LHR,
  purchases: readonly PatientPurchaseRow[] = [],
) {
  world.packages = [...purchases];
  const view = renderInTreatments(<Probe {...access} />, {
    file: FILE,
  });
  await waitFor(() => expect(latest()).toBeDefined());
  return { view, actions: latest()?.(treatment) ?? [] };
}

const select = (actions: { id: string; onSelect: () => void }[], id: string) =>
  actions.find((action) => action.id === id)?.onSelect();

describe('useTreatmentRowActions (H:4754)', () => {
  it('offers Check-in, Copy as next session, Edit and Reverse to a member with every gate', async () => {
    const { actions } = await actionsFor(EVERYTHING);
    expect(actions.map((action) => action.id)).toEqual([
      'check-in',
      'copy',
      'edit',
      'reverse',
    ]);
    expect(actions.find((action) => action.id === 'reverse')?.destructive).toBe(true);
    select(actions, 'reverse');
    expect(onReverse).toHaveBeenCalledWith(LHR);
  });

  it('leaves nothing to a member who may neither write nor log, nor on a reversed session', async () => {
    const none = await actionsFor({
      canCreate: false,
      canUpdate: false,
      canCheckIn: false,
    });
    expect(none.actions).toEqual([]);
    const reversed = await actionsFor(EVERYTHING, { ...LHR, status: 'reversed' });
    expect(reversed.actions).toEqual([]);
  });

  it('opens the aftercare check-in and the edit drawer by URL', async () => {
    const { view, actions } = await actionsFor(EVERYTHING);
    select(actions, 'check-in');
    await waitFor(() =>
      expect(view.router.state.location.pathname).toMatch(/\/check-ins\/create$/),
    );
    expect(view.router.state.location.search).toEqual({
      from: 'treatments',
      treatment: LHR.id,
    });
    select(actions, 'edit');
    await waitFor(() =>
      expect(view.router.state.location.pathname).toMatch(
        new RegExp(`/treatments/${LHR.id}/edit$`),
      ),
    );
  });

  it('copies a session as the next one — no further than the API’s last session', async () => {
    const { actions } = await actionsFor({ ...EVERYTHING, canUpdate: false });
    select(actions, 'copy');
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith('Session 2 added'),
    );
    world.treatments = [{ ...LHR, sessionNumber: 999 }];
    const last = await actionsFor(EVERYTHING, { ...LHR, sessionNumber: 999 });
    select(last.actions, 'copy');
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith('Session 999 added'),
    );
  });

  it('goes on from the patient’s last session, whichever one is copied (bug 24)', async () => {
    const [first, second, third] = [1, 2, 3].map((sessionNumber) => ({
      ...LHR,
      id: `trt_${sessionNumber}`,
      sessionNumber,
    }));
    world.treatments = [third, second, first];
    const { actions } = await actionsFor(EVERYTHING, first);
    select(actions, 'copy');
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith('Session 4 added'),
    );
  });

  it('copies onto its package only while the package can spend a session', async () => {
    const onPackage = { ...LHR, packageId: TEST_PACKAGE_ID };
    const open = await actionsFor(EVERYTHING, onPackage, [patientPackage()]);
    select(open.actions, 'copy');
    await waitFor(() =>
      expect(vi.mocked(createTreatment).mock.lastCall?.[0].input.packageId).toBe(
        TEST_PACKAGE_ID,
      ),
    );
    const usedUp = await actionsFor(EVERYTHING, onPackage, [
      patientPackage({ status: 'used_up', sessionsLeft: 0 }),
    ]);
    select(usedUp.actions, 'copy');
    await waitFor(() =>
      expect(vi.mocked(createTreatment).mock.lastCall?.[0].input.packageId).toBeNull(),
    );
    // Still recorded, with its offering: it can be billed.
    expect(vi.mocked(createTreatment).mock.lastCall?.[0].input.offeringId).toBe(
      LHR.offeringId,
    );
  });

  /** What Copy spent, for a session on the used-up package and these purchases. */
  async function copiedOnto(purchases: readonly PatientPurchaseRow[]) {
    vi.mocked(createTreatment).mockClear();
    const { actions } = await actionsFor(
      EVERYTHING,
      { ...LHR, packageId: TEST_PACKAGE_ID },
      purchases,
    );
    select(actions, 'copy');
    await waitFor(() => expect(createTreatment).toHaveBeenCalledOnce());
    return vi.mocked(createTreatment).mock.lastCall?.[0].input.packageId;
  }

  it('copies onto the renewed package of the same treatment, the one that ends first (bug 5)', async () => {
    const offeringId = LHR.offeringId ?? '';
    const empty = patientPackage({ offeringId, status: 'used_up', sessionsLeft: 0 });
    const later = patientPackage({
      id: 'poff_later',
      offeringId,
      validUntil: '2028-01-31',
    });
    const sooner = patientPackage({
      id: 'poff_sooner',
      offeringId,
      validUntil: '2027-01-31',
    });
    expect(await copiedOnto([later, sooner, empty])).toBe('poff_sooner');
    // With sessions left on the old one, that one goes first.
    expect(await copiedOnto([sooner, patientPackage({ offeringId })])).toBe(
      TEST_PACKAGE_ID,
    );
    // Another kind of purchase is never used.
    expect(await copiedOnto([paidPeel(), empty])).toBeNull();
  });

  it('reads the purchases as it copies — one bought since the page opened is spent', async () => {
    const offeringId = LHR.offeringId ?? '';
    const { actions } = await actionsFor(EVERYTHING, LHR);
    world.packages = [patientPackage({ offeringId })];
    vi.mocked(createTreatment).mockClear();
    select(actions, 'copy');
    await waitFor(() => expect(createTreatment).toHaveBeenCalledOnce());
    expect(vi.mocked(createTreatment).mock.lastCall?.[0].input).toMatchObject({
      packageId: TEST_PACKAGE_ID,
      offeringId,
    });
  });

  it('records nothing and says so when the purchases cannot be read', async () => {
    const { actions } = await actionsFor(EVERYTHING, LHR);
    world.failPackages = true;
    vi.mocked(createTreatment).mockClear();
    // On offer all the same: the failure is not taken for "bought nothing".
    expect(actions.find((action) => action.id === 'copy')?.disabled).toBeFalsy();
    select(actions, 'copy');
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
    expect(createTreatment).not.toHaveBeenCalled();
    expect(notifyMock.success).not.toHaveBeenCalled();
  });
});
