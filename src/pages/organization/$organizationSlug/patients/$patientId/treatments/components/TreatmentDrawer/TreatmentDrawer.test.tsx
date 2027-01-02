import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as DirectoryApiModule from '@/shared/api/app/directory-api.ts';
import type * as OfferingsApiModule from '@/shared/api/app/offerings-api.ts';
import type * as PatientPackagesApiModule from '@/shared/api/app/patient-packages-api.ts';
import { listPatientBoughtOfferings } from '@/shared/api/app/patient-packages-api.ts';
import type * as TreatmentsApiModule from '@/shared/api/app/treatments-api.ts';
import {
  createTreatment,
  listPatientTreatments,
  updateTreatment,
} from '@/shared/api/app/treatments-api.ts';
import type { VisitRecord } from '@/shared/api/app/visits-contracts.ts';
import type { ViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { appointmentRow } from '@/tests/utils/appointment-doubles.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { offeringRecord } from '@/tests/utils/offering-doubles.ts';
import { patientFile } from '@/tests/utils/patient-doubles.ts';

import {
  paidPeel,
  patientPackage,
  PEEL_ID,
  seededTreatmentsWorld,
  TEAM,
  TEST_PACKAGE_ID,
  TEST_SINGLE_ID,
  TEST_TREATMENT_ID,
  treatmentRecord,
  type TreatmentsWorld,
} from '../../__tests__/integration/treatment-doubles.ts';
import {
  renderTreatments,
  resetTreatments,
  type TreatmentsMember,
  treatmentsUrl,
} from '../../__tests__/integration/treatments-test-router.tsx';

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
vi.mock('@/shared/api/app/patient-packages-api.ts', async (importOriginal) => {
  const { packagesApiDouble } =
    await import('../../__tests__/integration/treatment-doubles.ts');
  return {
    ...(await importOriginal<typeof PatientPackagesApiModule>()),
    ...packagesApiDouble(world),
  };
});
vi.mock('@/shared/api/app/offerings-api.ts', async (importOriginal) => {
  const { offeringsApiDouble } =
    await import('../../__tests__/integration/treatment-doubles.ts');
  return {
    ...(await importOriginal<typeof OfferingsApiModule>()),
    ...offeringsApiDouble(world),
  };
});
// The open visit as a query over an in-memory record (its own read is `useVisits`' to test).
const visits = vi.hoisted(() => ({ open: null as VisitRecord | null }));
vi.mock('@/shared/hooks/useVisits/index.ts', async (importOriginal) => {
  const { useQuery } = await import('@tanstack/react-query');
  return {
    ...(await importOriginal<object>()),
    useOpenVisit: (patientId: string) =>
      useQuery({
        queryKey: ['test', 'open-visit', patientId],
        queryFn: async () => visits.open,
        enabled: patientId !== '',
      }),
  };
});
vi.mock('@/shared/api/app/today-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  moveFloorStage: vi.fn(async () => undefined),
}));
vi.mock('@/shared/api/app/directory-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof DirectoryApiModule>()),
  fetchTeamDirectory: vi.fn(async () => TEAM),
  // The roles the team doubles hold (Doctor): who may be a record's doctor.
  fetchRoleDirectory: (await import('@/tests/utils/app-shell-doubles.ts'))
    .fixtureRoleDirectory,
}));
// The member books at Vesu, the one branch the test price list is sold at (`offeringRecord`), and
// at Adajan, the main branch, which sells only what is sold everywhere (bug 198).
const SALE_BRANCHES = vi.hoisted(() => ({ picked: [] as string[] }));
vi.mock('@/shared/api/app/branches-api.ts', async (importOriginal) => {
  const { TEST_OFFERING_BRANCH_ID: vesu } =
    await import('@/tests/utils/offering-doubles.ts');
  const branch = (id: string, name: string, isMain: boolean) => ({
    id,
    name,
    tone: 'sage' as const,
    isMain,
    opensAt: '09:00',
    closesAt: '20:00',
    workingDays: [],
    reviewLink: null,
  });
  return {
    ...(await importOriginal<object>()),
    fetchActiveBranches: vi.fn(async () =>
      SALE_BRANCHES.picked.length > 0
        ? [
            branch('brn_adajan00000000000000', 'Adajan', true),
            branch(vesu, 'Vesu', false),
          ]
        : [branch(vesu, 'Vesu', true)],
    ),
  };
});
vi.mock('@/shared/tenancy/my-membership.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  findMyMembershipId: vi.fn(async () => TEAM[0]?.id ?? null),
}));
// The check-in drawer is the feedback group's; the stacked one only has to open and close.
vi.mock('../../../shared/components/CheckInDrawer/index.ts', () => ({
  CheckInDrawer: ({
    treatmentId,
    appointmentId,
    stacked,
    onClose,
  }: {
    treatmentId: string | null;
    appointmentId: string | null;
    stacked?: boolean;
    onClose: () => void;
  }) => (
    <div
      data-testid="check-in-drawer"
      data-treatment={treatmentId ?? ''}
      data-appointment={appointmentId ?? 'none'}
      data-stacked={String(Boolean(stacked))}
    >
      <button type="button" data-testid="check-in-drawer-dismiss" onClick={onClose}>
        Back
      </button>
    </div>
  ),
}));

const FILE = patientFile();
const url = (rest: string) => treatmentsUrl(FILE, rest);
/** A doctor signed in with both treatment codes. */
const WRITER: TreatmentsMember = {
  permissions: ['patient_treatment:create', 'patient_treatment:update', 'patient:update'],
};

/** The drawer once what it starts from is read — its skeleton has the same root. */
async function openedDrawer() {
  await screen.findByTestId('treatment-drawer-name');
  return screen.getByTestId('treatment-drawer');
}

async function openNew(member: TreatmentsMember = WRITER, search = '') {
  const user = userEvent.setup();
  const view = renderTreatments(url(`/create${search}`), { member });
  const drawer = await openedDrawer();
  return { ...view, user, drawer };
}

async function openEdit(member: TreatmentsMember = WRITER) {
  const user = userEvent.setup();
  const view = renderTreatments(url(`/${TEST_TREATMENT_ID}/edit`), { member });
  const drawer = await openedDrawer();
  return { ...view, user, drawer };
}

const lastCreate = () => vi.mocked(createTreatment).mock.lastCall?.[0];

beforeEach(() => {
  viewport.tier = 'desktop';
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  visits.open = null;
  SALE_BRANCHES.picked = [];
  Object.assign(world, seededTreatmentsWorld());
});
afterEach(() => resetTreatments());

describe('Treatment drawer (KICKOFF §6.6; S:38–39)', () => {
  it('opens a new treatment as the next session of the last one, with Quick fill', async () => {
    const { drawer, baseElement } = await openNew();
    expect(within(drawer).getByTestId('treatment-drawer-title')).toHaveTextContent(
      'New treatment',
    );
    expect(within(drawer).queryByTestId('treatment-drawer-tag')).not.toBeInTheDocument();
    expect(drawer).toHaveTextContent(
      'Fields follow the clinic specialty · switch if needed',
    );
    expect(within(drawer).getByTestId('treatment-drawer-badges')).toHaveTextContent(
      'Skin · laserSession 2',
    );
    expect(within(drawer).getByTestId('treatment-drawer-name')).toHaveValue(
      'LHR Full Face',
    );
    expect(within(drawer).getByTestId('treatment-drawer-step-session')).toHaveAttribute(
      'data-status',
      'open',
    );
    const fill = within(drawer).getByTestId('treatment-drawer-quick-fill');
    expect(
      within(fill).getByRole('button', { name: /Next session of LHR Full Face/ }),
    ).toBeVisible();
    expect(
      within(fill).getByTestId(`treatment-drawer-quick-fill-package-${TEST_PACKAGE_ID}`),
    ).toBeInTheDocument();
    // The name chips are the clinic's active treatments (`GET /app/offerings`).
    expect(await within(drawer).findByText('Underarm Peel')).toBeInTheDocument();
    expect(await axeForDialog(baseElement)).toHaveNoViolations();
  });

  it('fills the next session of the last treatment', async () => {
    const { user, drawer } = await openNew();
    await user.clear(within(drawer).getByTestId('treatment-drawer-name'));
    await user.click(within(drawer).getByTestId('treatment-drawer-quick-fill-next'));
    expect(within(drawer).getByTestId('treatment-drawer-name')).toHaveValue(
      'LHR Full Face',
    );
    expect(within(drawer).getByTestId('treatment-drawer-badges')).toHaveTextContent(
      'Session 2',
    );
  });

  it('switches to Dental, picks teeth and saves a blank name as “Treatment”', async () => {
    const { user, drawer, router } = await openNew();
    await user.clear(within(drawer).getByTestId('treatment-drawer-name'));
    await user.click(within(drawer).getByTestId('treatment-drawer-template-dental'));
    expect(within(drawer).getByTestId('treatment-drawer-badges')).toHaveTextContent(
      'Dental',
    );
    await user.click(within(drawer).getByTestId('treatment-drawer-step-details-trigger'));
    expect(within(drawer).getByText('Dental details')).toBeVisible();
    const tooth = within(drawer).getByTestId('treatment-drawer-tooth-18');
    await user.click(tooth);
    expect(tooth).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(drawer).getByTestId('treatment-drawer-save'));
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith('Treatment saved'),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe(url('')));
    expect(lastCreate()).toEqual({
      patientId: FILE.patient.id,
      input: expect.objectContaining({
        name: 'Treatment',
        template: 'dental',
        parameters: { teeth: '18' },
        // No longer her LHR session: the first of its own.
        sessionNumber: 1,
        aftercareCall: 'next_day',
        packageId: null,
      }),
      idempotencyKey: expect.any(String),
    });
  });

  it('spends a package session from "From package": the server numbers it (§6 #20)', async () => {
    const { user, drawer } = await openNew();
    await user.click(
      within(drawer).getByTestId(`treatment-drawer-package-${TEST_PACKAGE_ID}`),
    );
    expect(within(drawer).getByTestId('treatment-drawer-name')).toHaveValue(
      'LHR Full Face · B4G7',
    );
    expect(
      within(drawer).getByTestId('treatment-drawer-session-numbered'),
    ).toBeInTheDocument();
    expect(within(drawer).getByTestId('treatment-drawer-badges')).not.toHaveTextContent(
      'Session',
    );
    await user.click(within(drawer).getByTestId('treatment-drawer-save'));
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith('Treatment saved'),
    );
    expect(lastCreate()?.input).toMatchObject({
      packageId: TEST_PACKAGE_ID,
      offeringId: 'off_lhrpack000000000000000',
    });
    // The package now reads 2 of 7 used — the server's count, read again.
    expect(world.packages[0]?.sessionsUsed).toBe(2);
  });

  it('offers no package that cannot spend a session', async () => {
    world.packages = [
      patientPackage({ status: 'used_up', sessionsUsed: 7, sessionsLeft: 0 }),
    ];
    const { drawer } = await openNew();
    expect(
      within(drawer).queryByTestId(`treatment-drawer-package-${TEST_PACKAGE_ID}`),
    ).not.toBeInTheDocument();
    expect(
      within(drawer).queryByTestId(
        `treatment-drawer-quick-fill-package-${TEST_PACKAGE_ID}`,
      ),
    ).not.toBeInTheDocument();
  });

  it('says why a package session was refused and reads the packages again', async () => {
    world.refuseConflict = 'offering_used_up';
    const { user, drawer } = await openNew();
    await user.click(
      within(drawer).getByTestId(`treatment-drawer-package-${TEST_PACKAGE_ID}`),
    );
    const reads = vi.mocked(listPatientBoughtOfferings).mock.calls.length;
    await user.click(within(drawer).getByTestId('treatment-drawer-save'));
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
    await waitFor(() =>
      expect(vi.mocked(listPatientBoughtOfferings).mock.calls.length).toBeGreaterThan(
        reads,
      ),
    );
    expect(screen.getByTestId('treatment-drawer')).toBeInTheDocument();
  });

  it('shows the server’s field errors on their fields and opens their step', async () => {
    world.refuseFields = [
      { field: 'body.session_number', message: 'Too big: expected number to be <=999' },
    ];
    const { user, drawer } = await openNew();
    await user.click(
      within(drawer).getByTestId('treatment-drawer-step-aftercare-trigger'),
    );
    await user.click(within(drawer).getByTestId('treatment-drawer-save'));
    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith(
        'Too big: expected number to be <=999',
      ),
    );
    expect(within(drawer).getByTestId('treatment-drawer-session')).toBeVisible();
  });

  it('edits a treatment with its feedback line, saving with the read', async () => {
    const { user, drawer } = await openEdit();
    expect(within(drawer).getByTestId('treatment-drawer-title')).toHaveTextContent(
      'Edit treatment',
    );
    await user.click(
      within(drawer).getByTestId('treatment-drawer-step-aftercare-trigger'),
    );
    expect(within(drawer).getByTestId('treatment-drawer-feedback')).toHaveTextContent(
      /· Better 7\/10/,
    );
    await user.type(within(drawer).getByTestId('treatment-drawer-remark'), 'Settled');
    await user.click(within(drawer).getByTestId('treatment-drawer-save'));
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith('Treatment saved'),
    );
    expect(vi.mocked(updateTreatment).mock.lastCall?.[0]).toMatchObject({
      treatment: { id: TEST_TREATMENT_ID, updatedAt: '2026-10-01T09:30:00.000Z' },
      fields: { remark: 'Settled' },
    });
  });

  it('names an edited session’s package and keeps its number', async () => {
    world.treatments = [
      treatmentRecord({ packageId: TEST_PACKAGE_ID, sessionNumber: 2 }),
    ];
    const { drawer } = await openEdit();
    // "Uses 1 session of LHR Full Face · B4G7" — new copy (locales-C.json).
    expect(within(drawer).getByTestId('treatment-drawer-package')).toHaveTextContent(
      /LHR Full Face · B4G7|treatment\.package\.uses/,
    );
    expect(
      within(drawer).getByTestId('treatment-drawer-session-increase'),
    ).toBeDisabled();
  });

  it('logs a check-in from an edit: ⚡ "Log check-in" stacks the aftercare check-in, Back returns', async () => {
    const { user, drawer } = await openEdit();
    await user.click(within(drawer).getByTestId('treatment-drawer-quick-fill-check-in'));
    const checkIn = await screen.findByTestId('check-in-drawer');
    // The aftercare check-in follows the session and is taken at no visit.
    expect(checkIn).toHaveAttribute('data-treatment', TEST_TREATMENT_ID);
    expect(checkIn).toHaveAttribute('data-appointment', 'none');
    expect(checkIn).toHaveAttribute('data-stacked', 'true');
    // The stand-in sits outside the drawer's focus layer, which turns pointer events off there.
    fireEvent.click(within(checkIn).getByTestId('check-in-drawer-dismiss'));
    await waitFor(() =>
      expect(screen.queryByTestId('check-in-drawer')).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId('treatment-drawer')).toBeInTheDocument();
  });

  it('offers no "Log check-in" on a new treatment', async () => {
    const { drawer } = await openNew();
    expect(
      within(drawer).queryByTestId('treatment-drawer-quick-fill-check-in'),
    ).not.toBeInTheDocument();
  });

  it('reverses from the footer, after its reason', async () => {
    const { user, drawer, router } = await openEdit();
    await user.click(within(drawer).getByTestId('treatment-drawer-reverse'));
    const dialog = await screen.findByTestId('confirm-dialog');
    await user.click(within(dialog).getByTestId('confirm-reason-wrong-patient'));
    await user.click(within(dialog).getByTestId('confirm-accept'));
    await waitFor(() => expect(router.state.location.pathname).toBe(url('')));
    expect(world.treatments[0]).toMatchObject({ status: 'reversed' });
  });

  it('reads a reversed session only, with its reason', async () => {
    world.treatments = [
      treatmentRecord({
        status: 'reversed',
        reversedReason: 'Wrong patient',
        reversedAt: '2026-10-02T06:00:00.000Z',
      }),
    ];
    const { drawer } = await openEdit();
    expect(within(drawer).queryByTestId('treatment-drawer-save')).not.toBeInTheDocument();
    expect(
      within(drawer).queryByTestId('treatment-drawer-reverse'),
    ).not.toBeInTheDocument();
    // "Reversed 2 Oct · Wrong patient" — new copy (locales-C.json).
    expect(within(drawer).getByTestId('treatment-drawer-reversed')).toHaveTextContent(
      /Wrong patient|treatment\.reverse\.note/,
    );
  });

  it('reads only for a role without the treatment gate — the Front desk', async () => {
    const user = userEvent.setup();
    renderTreatments(url(`/${TEST_TREATMENT_ID}/edit`), {
      member: { role: 'front_desk' },
    });
    const drawer = await openedDrawer();
    expect(within(drawer).queryByTestId('treatment-drawer-save')).not.toBeInTheDocument();
    expect(within(drawer).getByTestId('treatment-drawer-summary')).toHaveTextContent(
      'View only · your role can’t change this',
    );
    // A check-in is Patients Edit's, as on the row: ⚡ "Log check-in" stays, alone.
    const fill = within(drawer).getByTestId('treatment-drawer-quick-fill');
    expect(
      within(fill)
        .getAllByRole('button')
        .map((chip) => chip.textContent),
    ).toEqual(['Log check-in']);
    await user.click(within(fill).getByTestId('treatment-drawer-quick-fill-check-in'));
    expect(await screen.findByTestId('check-in-drawer')).toBeInTheDocument();
  });
});

const TIGHTENING_ID = 'off_tight0000000000000000';

/** Six treatments on the price list, Skin tightening past the four chips, one of them a laser. */
const LONG_LIST = [
  offeringRecord({ id: PEEL_ID, name: 'Underarm Peel' }),
  offeringRecord({ id: 'off_acne', name: 'Acne Peel' }),
  offeringRecord({ id: 'off_botox', name: 'Botox' }),
  offeringRecord({ id: 'off_carbon', name: 'Carbon Facial' }),
  offeringRecord({ id: 'off_lhrarm', name: 'LHR Underarm', category: 'lhr' }),
  offeringRecord({ id: TIGHTENING_ID, name: 'Skin tightening' }),
];

const nameField = (drawer: HTMLElement) =>
  within(drawer).getByTestId('treatment-drawer-name');
const purchaseChip = (drawer: HTMLElement, id = TEST_SINGLE_ID) =>
  within(drawer).queryByTestId(`treatment-drawer-package-${id}`);

type User = ReturnType<typeof userEvent.setup>;

async function typeName(user: User, drawer: HTMLElement, name: string) {
  await user.clear(nameField(drawer));
  await user.type(nameField(drawer), name);
}

async function saveNew(user: User, drawer: HTMLElement) {
  await user.click(within(drawer).getByTestId('treatment-drawer-save'));
  await waitFor(() => expect(notifyMock.success).toHaveBeenCalledWith('Treatment saved'));
  return lastCreate()?.input;
}

describe('New treatment — what the patient paid ahead (bug 2)', () => {
  beforeEach(() => {
    world.packages = [paidPeel(), patientPackage()];
  });

  it('shows one paid peel, uses it when the peel is picked, and saves it 1 of 1 used', async () => {
    const { user, drawer } = await openNew();
    expect(purchaseChip(drawer)).toHaveAttribute('aria-pressed', 'false');
    expect(
      within(drawer).getByTestId(`treatment-drawer-quick-fill-package-${TEST_SINGLE_ID}`),
    ).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Underarm Peel' }));
    expect(purchaseChip(drawer)).toHaveAttribute('aria-pressed', 'true');
    expect(await saveNew(user, drawer)).toMatchObject({
      packageId: TEST_SINGLE_ID,
      offeringId: PEEL_ID,
    });
    expect(world.packages[0]).toMatchObject({ sessionsUsed: 1, sessionsLeft: 0 });
  });

  it('uses it for a typed name, and drops it for another treatment', async () => {
    const { user, drawer } = await openNew();
    await typeName(user, drawer, 'underarm  peel');
    expect(purchaseChip(drawer)).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(drawer).getByRole('button', { name: 'Back Peeling' }));
    expect(purchaseChip(drawer)).toHaveAttribute('aria-pressed', 'false');
    expect((await saveNew(user, drawer))?.packageId).toBeNull();
  });

  it('stays cleared until the treatment changes', async () => {
    const { user, drawer } = await openNew();
    const peel = within(drawer).getByRole('button', { name: 'Underarm Peel' });
    await user.click(peel);
    await user.click(purchaseChip(drawer) as HTMLElement);
    expect(purchaseChip(drawer)).toHaveAttribute('aria-pressed', 'false');
    // The same treatment again — picked, or a space typed after it — is no change.
    await user.click(peel);
    await user.type(nameField(drawer), ' ');
    expect(purchaseChip(drawer)).toHaveAttribute('aria-pressed', 'false');
    await user.click(within(drawer).getByRole('button', { name: 'Back Peeling' }));
    await user.click(peel);
    expect(purchaseChip(drawer)).toHaveAttribute('aria-pressed', 'true');
    // Cleared again, the session is billed on its own.
    await user.click(purchaseChip(drawer) as HTMLElement);
    expect(await saveNew(user, drawer)).toMatchObject({
      packageId: null,
      offeringId: PEEL_ID,
    });
  });

  it('opens on the purchase that pays the last treatment’s next session', async () => {
    world.treatments = [treatmentRecord({ name: 'Underarm Peel', offeringId: PEEL_ID })];
    const { drawer } = await openNew();
    expect(purchaseChip(drawer)).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens on a purchase paid a moment ago, and stays open through a refresh', async () => {
    world.treatments = [treatmentRecord({ name: 'Underarm Peel', offeringId: PEEL_ID })];
    world.packages = [];
    const { user, router, queryClient } = await openNew();
    await act(() => router.navigate({ href: url('') }));
    // Paid at the desk since, in another tab.
    world.packages = [paidPeel()];
    const sessionReads = vi.mocked(listPatientTreatments).mock.calls.length;
    await act(() => router.navigate({ href: url('/create') }));
    const drawer = await openedDrawer();
    // The app's own five minutes hold for the sessions: only the purchases are asked again.
    expect(vi.mocked(listPatientTreatments).mock.calls).toHaveLength(sessionReads);
    expect(purchaseChip(drawer)).toHaveAttribute('aria-pressed', 'true');
    await user.type(nameField(drawer), ' neck');
    const reads = vi.mocked(listPatientBoughtOfferings).mock.calls.length;
    await act(() => queryClient.invalidateQueries());
    expect(vi.mocked(listPatientBoughtOfferings).mock.calls.length).toBeGreaterThan(
      reads,
    );
    expect(screen.getByTestId('treatment-drawer')).toBe(drawer);
    expect(nameField(drawer)).toHaveValue('Underarm Peel neck');
  });

  it('never shows a used, expired or removed purchase, nor spends it', async () => {
    world.packages = [
      paidPeel({ status: 'used_up', sessionsUsed: 1, sessionsLeft: 0 }),
      paidPeel({ id: 'poff_expired', status: 'expired' }),
    ];
    const { user, drawer } = await openNew();
    expect(purchaseChip(drawer)).not.toBeInTheDocument();
    expect(purchaseChip(drawer, 'poff_expired')).not.toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Underarm Peel' }));
    expect(await saveNew(user, drawer)).toMatchObject({
      packageId: null,
      offeringId: PEEL_ID,
    });
  });

  it('lets go of a purchase another desk used up meanwhile', async () => {
    const { user, drawer } = await openNew();
    await user.click(within(drawer).getByRole('button', { name: 'Underarm Peel' }));
    world.packages = [paidPeel({ status: 'used_up', sessionsUsed: 1, sessionsLeft: 0 })];
    world.refuseConflict = 'offering_used_up';
    await user.click(within(drawer).getByTestId('treatment-drawer-save'));
    await waitFor(() => expect(purchaseChip(drawer)).not.toBeInTheDocument());
    world.refuseConflict = null;
    expect((await saveNew(user, drawer))?.packageId).toBeNull();
  });

  it('names the single purchase an edited session spent', async () => {
    world.treatments = [treatmentRecord({ packageId: TEST_SINGLE_ID })];
    world.packages = [paidPeel({ status: 'used_up', sessionsUsed: 1, sessionsLeft: 0 })];
    const { drawer } = await openEdit();
    expect(within(drawer).getByTestId('treatment-drawer-package')).toHaveTextContent(
      /Underarm Peel/,
    );
  });
});

describe('New treatment — the whole price list (bug 3)', () => {
  beforeEach(() => {
    world.offerings = LONG_LIST;
  });

  const list = (drawer: HTMLElement) =>
    within(drawer).queryByTestId('treatment-drawer-name-list');

  it('keeps four chips and no list while the chips say it all', async () => {
    world.offerings = LONG_LIST.slice(0, 4);
    const { drawer } = await openNew();
    expect(list(drawer)).not.toBeInTheDocument();
    expect(within(drawer).getAllByTestId(/^treatment-drawer-name-quick-/)).toHaveLength(
      4,
    );
  });

  it('searches and picks any treatment by keyboard, laser ones too', async () => {
    const { user, drawer, baseElement } = await openNew();
    expect(within(drawer).getAllByTestId(/^treatment-drawer-name-quick-/)).toHaveLength(
      4,
    );
    const trigger = within(drawer).getByRole('button', { name: /Pick a treatment/ });
    expect(trigger).toBe(list(drawer));
    trigger.focus();
    await user.keyboard('{ArrowDown}');
    const search = await screen.findByPlaceholderText('Search treatments');
    for (const { id } of LONG_LIST) {
      expect(
        screen.getByTestId(`treatment-drawer-name-list-option-${id}`),
      ).toBeInTheDocument();
    }
    await user.type(search, 'tight');
    await user.keyboard('{Enter}');
    expect(nameField(drawer)).toHaveValue('Skin tightening');
    expect(list(drawer)).toHaveTextContent('Skin tightening');
    expect(await axeForDialog(baseElement)).toHaveNoViolations();
    expect(await saveNew(user, drawer)).toMatchObject({
      name: 'Skin tightening',
      offeringId: TIGHTENING_ID,
    });
  });

  it('links a name typed like the list’s, and leaves a free one free', async () => {
    const { user, drawer } = await openNew();
    await typeName(user, drawer, 'skin  TIGHTENING ');
    expect(list(drawer)).toHaveTextContent('Skin tightening');
    await user.type(nameField(drawer), 'neck');
    expect(list(drawer)).toHaveTextContent('Pick a treatment');
    expect((await saveNew(user, drawer))?.offeringId).toBeNull();
  });

  it('opens on the last treatment linked by its name when it was saved without its link', async () => {
    world.treatments = [treatmentRecord({ name: 'Skin tightening', offeringId: null })];
    const { user, drawer } = await openNew();
    expect((await saveNew(user, drawer))?.offeringId).toBe(TIGHTENING_ID);
  });

  it('opens without the list when its read fails', async () => {
    world.failOfferings = true;
    const { user, drawer } = await openNew();
    expect(list(drawer)).not.toBeInTheDocument();
    await typeName(user, drawer, 'Skin tightening');
    expect((await saveNew(user, drawer))?.offeringId).toBeNull();
  });

  it('links an unlinked session on its edit', async () => {
    world.treatments = [treatmentRecord({ name: 'Tightening', offeringId: null })];
    const { user, drawer } = await openEdit();
    await user.click(list(drawer) as HTMLElement);
    await user.click(
      await screen.findByTestId(`treatment-drawer-name-list-option-${TIGHTENING_ID}`),
    );
    await user.click(within(drawer).getByTestId('treatment-drawer-save'));
    await waitFor(() => expect(notifyMock.success).toHaveBeenCalled());
    expect(vi.mocked(updateTreatment).mock.lastCall?.[0].fields).toMatchObject({
      name: 'Skin tightening',
      offeringId: TIGHTENING_ID,
    });
  });

  it('gives the list a 44px trigger on a phone', async () => {
    viewport.tier = 'phone';
    const { drawer } = await openNew();
    expect(list(drawer)).toHaveClass('min-h-11');
  });

  it('holds the list on a view-only drawer', async () => {
    const { drawer } = await openEdit({ role: 'front_desk' });
    expect(list(drawer)).toBeDisabled();
  });
});

describe('New treatment from the visit flow (bug 3)', () => {
  const VISIT_ID = 'appt_priya000000000000000';
  const visitFor = (booking: Parameters<typeof appointmentRow>[0]): VisitRecord => ({
    appointmentId: VISIT_ID,
    booking: appointmentRow({ id: VISIT_ID, status: 'checked_in', ...booking }),
    stage: 'treatment',
    stageAt: null,
    pausedAt: null,
  });
  const openInFlow = () => openNew(WRITER, '?visit=open');

  beforeEach(() => {
    world.offerings = LONG_LIST;
    visits.open = visitFor({ type: 'treatment', offeringId: TIGHTENING_ID });
  });

  it('starts on the booked treatment, session 1, and saves it linked at the visit', async () => {
    const { user, drawer } = await openInFlow();
    expect(nameField(drawer)).toHaveValue('Skin tightening');
    expect(within(drawer).getByTestId('treatment-drawer-badges')).toHaveTextContent(
      'Session 1',
    );
    expect(await saveNew(user, drawer)).toMatchObject({
      name: 'Skin tightening',
      offeringId: TIGHTENING_ID,
      sessionNumber: 1,
      appointmentId: VISIT_ID,
      packageId: null,
    });
  });

  it('starts on a built-in booking’s words: linked when listed, by name when not', async () => {
    world.offerings = [
      ...LONG_LIST,
      offeringRecord({ id: 'off_hydra', name: 'Hydrafacial' }),
    ];
    const booked = { type: 'treatment', offeringId: null } as const;
    visits.open = visitFor({ ...booked, serviceLabel: 'Hydrafacial' });
    const listed = await openInFlow();
    expect((await saveNew(listed.user, listed.drawer))?.offeringId).toBe('off_hydra');
    listed.unmount();
    visits.open = visitFor({ ...booked, serviceLabel: 'Peel' });
    const { drawer } = await openInFlow();
    expect(nameField(drawer)).toHaveValue('Peel');
  });

  it('keeps the name alone of a booked treatment off the price list', async () => {
    visits.open = visitFor({
      type: 'treatment',
      offeringId: 'off_retired',
      serviceLabel: 'Old facial',
    });
    const { user, drawer } = await openInFlow();
    expect(await saveNew(user, drawer)).toMatchObject({
      name: 'Old facial',
      offeringId: null,
      packageId: null,
    });
  });

  it('counts on from the last done session of that offering, on the purchase that pays it', async () => {
    world.treatments = [
      treatmentRecord({ id: 'trt_other', sessionNumber: 8 }),
      treatmentRecord({
        id: 'trt_reversed',
        offeringId: PEEL_ID,
        status: 'reversed',
        sessionNumber: 5,
      }),
      treatmentRecord({ id: 'trt_peel', offeringId: PEEL_ID, sessionNumber: 2 }),
    ];
    world.packages = [paidPeel()];
    visits.open = visitFor({ type: 'treatment', offeringId: PEEL_ID });
    const { user, drawer } = await openInFlow();
    expect(nameField(drawer)).toHaveValue('Underarm Peel');
    expect(purchaseChip(drawer)).toHaveAttribute('aria-pressed', 'true');
    // Cleared, the session goes by the patient's own count.
    await user.click(purchaseChip(drawer) as HTMLElement);
    expect(within(drawer).getByTestId('treatment-drawer-badges')).toHaveTextContent(
      'Session 3',
    );
  });

  it('starts a booked package session on its package', async () => {
    const pack = patientPackage();
    visits.open = visitFor({ type: 'package_session', offeringId: pack.offeringId });
    const { user, drawer } = await openInFlow();
    expect(nameField(drawer)).toHaveValue(pack.name);
    expect(purchaseChip(drawer, pack.id)).toHaveAttribute('aria-pressed', 'true');
    expect((await saveNew(user, drawer))?.packageId).toBe(pack.id);
  });

  it('continues the last session once the booked one is done at the visit', async () => {
    world.treatments = [
      treatmentRecord(),
      treatmentRecord({
        id: 'trt_done',
        offeringId: TIGHTENING_ID,
        appointmentId: VISIT_ID,
      }),
    ];
    const { drawer } = await openInFlow();
    expect(nameField(drawer)).toHaveValue('LHR Full Face');
  });

  it('continues the last session on a consultation’s visit', async () => {
    visits.open = visitFor({ type: 'consultation', offeringId: 'off_consult' });
    const { drawer } = await openInFlow();
    expect(nameField(drawer)).toHaveValue('LHR Full Face');
  });
});

describe('“Next session of …” after a renewal (bug 5)', () => {
  it('uses the renewed package', async () => {
    const offeringId = 'off_lhrpack000000000000000';
    world.treatments = [
      treatmentRecord({ packageId: TEST_PACKAGE_ID, offeringId, sessionNumber: 7 }),
    ];
    world.packages = [
      patientPackage({
        id: 'poff_renewed',
        sessionsTotal: 4,
        sessionsUsed: 0,
        sessionsLeft: 4,
      }),
      patientPackage({ status: 'used_up', sessionsUsed: 7, sessionsLeft: 0 }),
    ];
    const { user, drawer } = await openNew();
    await user.click(within(drawer).getByRole('button', { name: 'Back Peeling' }));
    expect(purchaseChip(drawer, 'poff_renewed')).toHaveAttribute('aria-pressed', 'false');
    await user.click(within(drawer).getByTestId('treatment-drawer-quick-fill-next'));
    expect((await saveNew(user, drawer))?.packageId).toBe('poff_renewed');
    expect(world.packages[0]).toMatchObject({ sessionsUsed: 1, sessionsLeft: 3 });
  });

  it('records the session outside a purchase, billable, with none left', async () => {
    // The clinic still sells it.
    world.offerings.push(
      offeringRecord({
        id: 'off_lhr00000000000000000',
        category: 'package',
        isActive: true,
      }),
    );
    world.treatments = [treatmentRecord({ packageId: TEST_PACKAGE_ID })];
    world.packages = [
      patientPackage({ status: 'used_up', sessionsUsed: 7, sessionsLeft: 0 }),
      paidPeel(),
    ];
    const { user, drawer } = await openNew();
    await user.click(within(drawer).getByTestId('treatment-drawer-quick-fill-next'));
    expect(await saveNew(user, drawer)).toMatchObject({
      packageId: null,
      offeringId: 'off_lhr00000000000000000',
      sessionNumber: 2,
    });
  });
});

describe('New treatment — the name of a session on a purchase', () => {
  beforeEach(() => {
    world.packages = [patientPackage(), paidPeel()];
  });

  it('keeps the package through a name of the person’s own, and drops it for another treatment', async () => {
    const { user, drawer } = await openNew();
    await user.click(purchaseChip(drawer, TEST_PACKAGE_ID) as HTMLElement);
    // "<package> x", then the x taken back: the package's name is on no list.
    await user.type(nameField(drawer), ' x');
    expect(purchaseChip(drawer, TEST_PACKAGE_ID)).toHaveAttribute('aria-pressed', 'true');
    await user.type(nameField(drawer), '{Backspace}{Backspace}');
    expect(purchaseChip(drawer, TEST_PACKAGE_ID)).toHaveAttribute('aria-pressed', 'true');
    await typeName(user, drawer, 'Back Peeling');
    expect(purchaseChip(drawer, TEST_PACKAGE_ID)).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    // Another treatment that is paid ahead moves to its own purchase.
    await typeName(user, drawer, 'Underarm Peel');
    expect(purchaseChip(drawer)).toHaveAttribute('aria-pressed', 'true');
    await user.click(purchaseChip(drawer, TEST_PACKAGE_ID) as HTMLElement);
    await user.type(nameField(drawer), ' left side');
    expect(await saveNew(user, drawer)).toMatchObject({
      name: 'LHR Full Face · B4G7 left side',
      packageId: TEST_PACKAGE_ID,
      offeringId: 'off_lhrpack000000000000000',
    });
  });

  describe('typed over what the form opened on', () => {
    const typed = async (text: string, blank = false) => {
      world.treatments = blank
        ? []
        : [treatmentRecord({ name: 'Underarm Peel', offeringId: PEEL_ID })];
      world.packages = [paidPeel()];
      const { user, drawer } = await openNew();
      if (text.startsWith('+')) await user.type(nameField(drawer), text.slice(1));
      else await typeName(user, drawer, text);
      return saveNew(user, drawer);
    };
    const SPENT = { packageId: paidPeel().id, offeringId: PEEL_ID };
    const FREE = { packageId: null, offeringId: null };

    it.each([
      ['words added', '+ left side', SPENT],
      ['a letter taken back and typed again, then words', '+{Backspace}l left', SPENT],
      ['the same name from scratch, then words', 'underarm  peel (left)', SPENT],
      ['another word that starts alike', 'Underarm Peeling gel', FREE],
      ['another treatment’s name', 'Mole removal', FREE],
    ])('%s', async (_what, text, expected) => {
      expect(await typed(text)).toMatchObject(expected);
    });

    it('takes no purchase on the way through a listed name on a blank form', async () => {
      expect(await typed('Underarm Peel consultation kit', true)).toMatchObject(FREE);
    });

    it('goes to a longer name on the list, not the shorter one it starts with', async () => {
      world.offerings.push(
        offeringRecord({
          id: 'off_deluxe',
          name: 'Underarm Peel deluxe',
          category: 'treatment',
          isActive: true,
        }),
      );
      expect(await typed('+ deluxe')).toMatchObject({
        packageId: null,
        offeringId: 'off_deluxe',
      });
    });
  });

  it('does not bring back a purchase the person cleared when words are added', async () => {
    world.treatments = [treatmentRecord({ name: 'Underarm Peel', offeringId: PEEL_ID })];
    world.packages = [paidPeel()];
    const { user, drawer } = await openNew();
    await user.click(purchaseChip(drawer) as HTMLElement);
    await user.type(nameField(drawer), ' left');
    // Still the listed treatment, billed on its own.
    expect(await saveNew(user, drawer)).toMatchObject({
      packageId: null,
      offeringId: PEEL_ID,
    });
  });

  it('keeps a package picked by Quick fill after typing, and a renamed last session’s', async () => {
    world.packages = [patientPackage(), paidPeel()];
    const { user, drawer } = await openNew();
    await typeName(user, drawer, 'Underarm Peel');
    await user.click(
      within(drawer).getByTestId(
        `treatment-drawer-quick-fill-package-${TEST_PACKAGE_ID}`,
      ),
    );
    await user.type(nameField(drawer), ' left side');
    expect(await saveNew(user, drawer)).toMatchObject({ packageId: TEST_PACKAGE_ID });
  });

  it('keeps the name alone of a next session the clinic no longer sells', async () => {
    world.treatments = [
      treatmentRecord({ name: 'Old Peel', offeringId: 'off_retired', packageId: null }),
    ];
    world.packages = [];
    const { user, drawer } = await openNew();
    await user.click(within(drawer).getByTestId('treatment-drawer-quick-fill-next'));
    expect(await saveNew(user, drawer)).toMatchObject({
      name: 'Old Peel',
      offeringId: null,
    });
  });
});

describe('New treatment — while its reads run or fail', () => {
  beforeEach(() => {
    world.treatments = [treatmentRecord({ name: 'Underarm Peel', offeringId: PEEL_ID })];
    world.packages = [paidPeel()];
  });

  it('leaves a purchase the person cleared through a refresh that fails, then answers', async () => {
    const { user, drawer, queryClient } = await openNew();
    await user.click(purchaseChip(drawer) as HTMLElement);
    for (const fails of [true, false]) {
      world.failPackages = fails;
      await act(async () => {
        await queryClient.refetchQueries();
      });
      expect(purchaseChip(drawer)).toHaveAttribute('aria-pressed', 'false');
    }
  });

  it('shows the drawer’s skeleton until the purchases are read again', async () => {
    const { router } = await openNew();
    await act(() => router.navigate({ href: url('') }));
    let release = () => {};
    world.holdPackages = new Promise((resolve) => {
      release = resolve;
    });
    await act(() => router.navigate({ href: url('/create') }));
    expect(await screen.findByTestId('treatment-drawer-skeleton')).toBeInTheDocument();
    expect(screen.getByTestId('treatment-drawer-title')).toHaveTextContent(
      'New treatment',
    );
    expect(screen.queryByTestId('treatment-drawer-name')).not.toBeInTheDocument();
    release();
    expect(purchaseChip(await openedDrawer())).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens an edit on the copy it holds, without waiting for the refresh', async () => {
    const { router } = await openNew();
    await act(() => router.navigate({ href: url('') }));
    world.holdPackages = new Promise(() => {});
    await act(() => router.navigate({ href: url(`/${TEST_TREATMENT_ID}/edit`) }));
    expect(await openedDrawer()).toHaveTextContent('Edit treatment');
  });

  it('reads the purchases as it saves when they could not be read, and saves nothing if they fail again', async () => {
    world.failPackages = true;
    const { user, drawer } = await openNew();
    expect(purchaseChip(drawer)).not.toBeInTheDocument();
    vi.mocked(createTreatment).mockClear();
    const save = within(drawer).getByTestId('treatment-drawer-save');
    await user.click(save);
    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ id: 'treatment-save-failed' }),
      ),
    );
    expect(createTreatment).not.toHaveBeenCalled();
    world.failPackages = false;
    await user.click(save);
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith('Treatment saved'),
    );
    expect(lastCreate()?.input).toMatchObject({
      packageId: TEST_SINGLE_ID,
      offeringId: PEEL_ID,
    });
  });

  it('picks the purchase when the failed read answers with the drawer open', async () => {
    world.failPackages = true;
    const { drawer, queryClient } = await openNew();
    world.failPackages = false;
    await act(() => queryClient.refetchQueries());
    await waitFor(() =>
      expect(purchaseChip(drawer)).toHaveAttribute('aria-pressed', 'true'),
    );
  });
});

describe('New treatment — the session number of another treatment', () => {
  const number = (drawer: HTMLElement) =>
    within(drawer).getByTestId('treatment-drawer-session');

  beforeEach(() => {
    world.packages = [];
    world.treatments = [
      treatmentRecord({ sessionNumber: 7 }),
      treatmentRecord({ id: 'trt_peel', offeringId: PEEL_ID, sessionNumber: 2 }),
    ];
  });

  it('follows the last done session of the treatment picked, else 1', async () => {
    const { user, drawer } = await openNew();
    expect(number(drawer)).toHaveValue('8');
    await user.click(within(drawer).getByRole('button', { name: 'Underarm Peel' }));
    expect(number(drawer)).toHaveValue('3');
    await user.click(within(drawer).getByRole('button', { name: 'Back Peeling' }));
    expect(number(drawer)).toHaveValue('1');
    await typeName(user, drawer, 'underarm peel');
    expect(number(drawer)).toHaveValue('3');
    await typeName(user, drawer, 'Something new');
    expect((await saveNew(user, drawer))?.sessionNumber).toBe(1);
  });

  it('leaves a number the person set', async () => {
    const { user, drawer } = await openNew();
    await user.click(within(drawer).getByTestId('treatment-drawer-session-increase'));
    await user.click(within(drawer).getByRole('button', { name: 'Underarm Peel' }));
    expect(number(drawer)).toHaveValue('9');
  });
});

describe('New treatment — only what the branch sells (bug 198)', () => {
  const PICO = offeringRecord({
    id: 'off_pico000000000000000000',
    name: 'Pico laser toning',
    category: 'treatment',
  });
  const GLOW = offeringRecord({
    id: 'off_glow000000000000000000',
    name: 'Glow facial',
    category: 'treatment',
    branchIds: [],
  });

  it('offers at the main branch only what is sold there — an offering of Vesu is not', async () => {
    // Two branches, no header pick: a new session is at the main branch, Adajan.
    SALE_BRANCHES.picked = ['two'];
    world.offerings = [PICO, GLOW];
    const { drawer } = await openNew();
    const chips = within(drawer).getAllByTestId(/^treatment-drawer-name-quick-/);
    expect(chips.map((chip) => chip.textContent)).toEqual(['Glow facial']);
  });

  it('offers it where it is sold', async () => {
    world.offerings = [PICO, GLOW];
    const { drawer } = await openNew();
    const chips = within(drawer).getAllByTestId(/^treatment-drawer-name-quick-/);
    expect(chips.map((chip) => chip.textContent)).toEqual([
      'Glow facial',
      'Pico laser toning',
    ]);
  });
});
