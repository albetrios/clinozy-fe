import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  listPatientBoughtOfferings,
  patientPackageQueryKeys,
} from '@/shared/api/app/patient-packages-api.ts';
import type { PatientPurchaseRow } from '@/shared/api/app/patient-packages-contracts.ts';
import { moveFloorStage } from '@/shared/api/app/today-api.ts';
import {
  listPatientTreatments,
  treatmentQueryKeys,
} from '@/shared/api/app/treatments-api.ts';
import type { TreatmentRecord } from '@/shared/api/app/treatments-contracts.ts';
import type { VisitRecord } from '@/shared/api/app/visits-contracts.ts';
import { appointmentRow } from '@/tests/utils/appointment-doubles.ts';
import {
  patientFile,
  TEST_CONTACT_ID,
  TEST_PATIENT_ID,
} from '@/tests/utils/patient-doubles.ts';

import {
  patientFileUrl,
  renderInPatientFile,
  resetPatientFile,
} from '../../../__tests__/integration/patient-file-test-router.tsx';
import { useVisitFlowReturn, visitFlowSearch } from './useVisitFlowReturn.ts';

// The open visit as a query over an in-memory record (its own read is `useVisits`' to test).
const visits = vi.hoisted(() => ({
  open: null as VisitRecord | null,
  /** The visits a link may name, by booking id — open, and this patient's (bug 187). */
  byId: {} as Record<string, VisitRecord>,
  asked: [] as string[],
  named: [] as (string | undefined)[],
}));
vi.mock('@/shared/hooks/useVisits/index.ts', async (importOriginal) => {
  const { useQuery } = await import('@tanstack/react-query');
  return {
    ...(await importOriginal<object>()),
    useOpenVisit: (patientId: string, appointmentId?: string) =>
      useQuery({
        queryKey: ['test', 'open-visit', patientId, appointmentId ?? null],
        queryFn: async () => {
          visits.asked.push(patientId);
          visits.named.push(appointmentId);
          // A named visit is that one or none — never the day's first (bug 187).
          return appointmentId ? (visits.byId[appointmentId] ?? null) : visits.open;
        },
        enabled: patientId !== '',
      }),
  };
});
vi.mock('@/shared/api/app/today-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  moveFloorStage: vi.fn(async () => undefined),
}));
vi.mock('@/shared/api/app/patient-packages-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listPatientBoughtOfferings: vi.fn(async () => []),
}));
vi.mock('@/shared/api/app/treatments-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listPatientTreatments: vi.fn(async () => []),
}));

const APPOINTMENT_ID = 'appt_priya000000000000000';
/** Priya's second visit today — the chemical peel after the consultation (bug 187). */
const PEEL_ID = 'appt_priyapeel000000000000';

/** Priya's visit, with the doctor, for a booking of `type`. */
const visitOf = (
  type: VisitRecord['booking']['type'] = 'consultation',
  stage: VisitRecord['stage'] = 'with_doctor',
  appointmentId: string = APPOINTMENT_ID,
): VisitRecord => ({
  appointmentId,
  booking: appointmentRow({
    id: appointmentId,
    type,
    contactId: TEST_CONTACT_ID,
    patientId: TEST_PATIENT_ID,
    status: 'checked_in',
  }),
  stage,
  stageAt: null,
  pausedAt: null,
});

/** Shows what the hook reads, with its ways out and its stage moves. */
function Probe() {
  const flow = useVisitFlowReturn();
  return (
    <div>
      <output data-testid="state">
        {JSON.stringify({
          inFlow: flow.inFlow,
          ready: flow.ready,
          fromToday: flow.fromToday,
          visit: flow.visit?.appointmentId ?? null,
        })}
      </output>
      <button type="button" onClick={flow.backToFlow}>
        back
      </button>
      <button type="button" onClick={flow.leaveFlow}>
        leave
      </button>
      <button type="button" onClick={() => flow.advanceAfter('prescription')}>
        rx written
      </button>
      <button type="button" onClick={() => flow.advanceAfter('treatment')}>
        session recorded
      </button>
    </div>
  );
}

const state = () => JSON.parse(screen.getByTestId('state').textContent ?? '{}');

async function openAt(path: string) {
  const view = renderInPatientFile(<Probe />, { file: patientFile() });
  await act(() => view.router.navigate({ href: patientFileUrl(TEST_PATIENT_ID, path) }));
  return view;
}

beforeEach(() => {
  visits.open = visitOf();
  visits.byId = {
    [APPOINTMENT_ID]: visitOf(),
    [PEEL_ID]: visitOf('treatment', 'treatment', PEEL_ID),
  };
  visits.asked = [];
  visits.named = [];
  vi.mocked(listPatientBoughtOfferings).mockResolvedValue([]);
  vi.mocked(listPatientTreatments).mockResolvedValue([]);
});
afterEach(() => {
  resetPatientFile();
  vi.mocked(moveFloorStage).mockClear();
});

describe('visitFlowSearch (L-64)', () => {
  it('keeps the flow open, and Today as the way back only when it came from there', () => {
    expect(visitFlowSearch('today')).toEqual({ visit: 'open', from: 'today' });
    expect(visitFlowSearch('prescriptions')).toEqual({ visit: 'open' });
    expect(visitFlowSearch(undefined)).toEqual({ visit: 'open' });
  });

  it('keeps the visit the flow is on (bug 187)', () => {
    expect(visitFlowSearch('today', PEEL_ID)).toEqual({
      visit: 'open',
      appointment: PEEL_ID,
      from: 'today',
    });
    expect(visitFlowSearch(undefined, PEEL_ID)).toEqual({
      visit: 'open',
      appointment: PEEL_ID,
    });
  });
});

describe('useVisitFlowReturn (KICKOFF §6.6; L-64)', () => {
  it('is out of the flow without `visit=open`, and reads no visit', async () => {
    await openAt('/prescriptions/create');
    await waitFor(() =>
      expect(state()).toEqual({
        inFlow: false,
        ready: true,
        fromToday: false,
        visit: null,
      }),
    );
    expect(visits.asked).toEqual([]);
  });

  it('reads the open visit in the flow, goes back to it, and leaves for Today', async () => {
    const user = userEvent.setup();
    const { router } = await openAt('/prescriptions/create?visit=open&from=today');
    await waitFor(() =>
      expect(state()).toEqual({
        inFlow: true,
        ready: true,
        fromToday: true,
        visit: APPOINTMENT_ID,
      }),
    );
    expect(visits.asked).toEqual([TEST_PATIENT_ID]);
    await user.click(screen.getByRole('button', { name: 'back' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(
        patientFileUrl(TEST_PATIENT_ID, '/timeline'),
      ),
    );
    // Back on the visit it read, named from now on (bug 187).
    expect(router.state.location.search).toEqual({
      visit: 'open',
      appointment: APPOINTMENT_ID,
      from: 'today',
    });
    await user.click(screen.getByRole('button', { name: 'leave' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/organization/acme/today'),
    );
  });

  it('reads the visit the link names — the second of two open visits — and goes back to it (bug 187)', async () => {
    const user = userEvent.setup();
    const { router } = await openAt(
      `/treatments/create?visit=open&appointment=${PEEL_ID}&from=today`,
    );
    await waitFor(() =>
      expect(state()).toEqual({
        inFlow: true,
        ready: true,
        fromToday: true,
        visit: PEEL_ID,
      }),
    );
    expect(visits.named).toEqual([PEEL_ID]);
    await user.click(screen.getByRole('button', { name: 'back' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(
        patientFileUrl(TEST_PATIENT_ID, '/timeline'),
      ),
    );
    expect(router.state.location.search).toEqual({
      visit: 'open',
      appointment: PEEL_ID,
      from: 'today',
    });
  });

  it('never swaps a named visit that closed, or is another patient’s, for the open one (bug 187)', async () => {
    const OTHER_ID = 'appt_someoneelse0000000000';
    await openAt(`/treatments/create?visit=open&appointment=${OTHER_ID}`);
    await waitFor(() =>
      expect(state()).toEqual({
        inFlow: true,
        ready: true,
        fromToday: false,
        visit: null,
      }),
    );
    expect(visits.named).toEqual([OTHER_ID]);
  });

  it('reads no visit in the flow when none is open', async () => {
    visits.open = null;
    await openAt('/treatments/create?visit=open');
    await waitFor(() =>
      expect(state()).toEqual({
        inFlow: true,
        ready: true,
        fromToday: false,
        visit: null,
      }),
    );
  });

  it('leaves for the Overview when the flow did not come from Today', async () => {
    const user = userEvent.setup();
    const { router } = await openAt('/timeline?visit=open');
    await user.click(await screen.findByRole('button', { name: 'leave' }));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
    expect(router.state.location.pathname).toBe(
      patientFileUrl(TEST_PATIENT_ID, '/timeline'),
    );
  });
});

describe('advanceAfter — the stage after a record (Q8, the plan’s proposal)', () => {
  /** The stage moves the server was asked for. */
  const moves = () =>
    vi
      .mocked(moveFloorStage)
      .mock.calls.map(([vars]) => [vars.appointmentId, vars.stage]);

  /** In the flow with the visit, its packages and sessions read — then a record written. */
  async function recorded(button: 'rx written' | 'session recorded') {
    const user = userEvent.setup();
    const { queryClient } = await openAt('/prescriptions/create?visit=open');
    await waitFor(() => expect(state().visit).toBe(APPOINTMENT_ID));
    await waitFor(() => {
      expect(
        queryClient.getQueryData(
          patientPackageQueryKeys.bought('org_test', TEST_PATIENT_ID),
        ),
      ).toBeDefined();
      expect(
        queryClient.getQueryData(treatmentQueryKeys.patient('org_test', TEST_PATIENT_ID)),
      ).toBeDefined();
    });
    await user.click(screen.getByRole('button', { name: button }));
  }

  it('sends a consultation’s visit to Checkout after its Rx', async () => {
    await recorded('rx written');
    await waitFor(() => expect(moves()).toEqual([[APPOINTMENT_ID, 'checkout']]));
  });

  it('sends a treatment visit to Treatment after its Rx — a session is due', async () => {
    visits.open = visitOf('treatment');
    await recorded('rx written');
    await waitFor(() => expect(moves()).toEqual([[APPOINTMENT_ID, 'treatment']]));
  });

  it('counts a package that can still spend a session, on a follow-up', async () => {
    visits.open = visitOf('follow_up');
    vi.mocked(listPatientBoughtOfferings).mockResolvedValue([
      { id: 'poff_pack', status: 'active', sessionsLeft: 2 } as PatientPurchaseRow,
    ]);
    await recorded('rx written');
    await waitFor(() => expect(moves()).toEqual([[APPOINTMENT_ID, 'treatment']]));
  });

  it('counts a single treatment paid ahead (bug 2)', async () => {
    visits.open = visitOf('follow_up');
    vi.mocked(listPatientBoughtOfferings).mockResolvedValue([
      {
        id: 'poff_single',
        status: 'active',
        sessionsLeft: 1,
        isPackage: false,
      } as PatientPurchaseRow,
    ]);
    await recorded('rx written');
    await waitFor(() => expect(moves()).toEqual([[APPOINTMENT_ID, 'treatment']]));
  });

  it('goes to Checkout after the Rx when the paid treatment is used', async () => {
    visits.open = visitOf('follow_up');
    vi.mocked(listPatientBoughtOfferings).mockResolvedValue([
      { id: 'poff_single', status: 'used_up', sessionsLeft: 0 } as PatientPurchaseRow,
    ]);
    await recorded('rx written');
    await waitFor(() => expect(moves()).toEqual([[APPOINTMENT_ID, 'checkout']]));
  });

  it('goes to Checkout after the Rx once the session is recorded at the visit', async () => {
    visits.open = visitOf('treatment');
    vi.mocked(listPatientTreatments).mockResolvedValue([
      { appointmentId: APPOINTMENT_ID, status: 'done' } as TreatmentRecord,
    ]);
    await recorded('rx written');
    await waitFor(() => expect(moves()).toEqual([[APPOINTMENT_ID, 'checkout']]));
  });

  it('sends the visit to Checkout after a session', async () => {
    await recorded('session recorded');
    await waitFor(() => expect(moves()).toEqual([[APPOINTMENT_ID, 'checkout']]));
  });

  it('moves the named visit — the peel — never the day’s first (bug 187)', async () => {
    const user = userEvent.setup();
    const { queryClient } = await openAt(
      `/treatments/create?visit=open&appointment=${PEEL_ID}`,
    );
    await waitFor(() => expect(state().visit).toBe(PEEL_ID));
    await waitFor(() =>
      expect(
        queryClient.getQueryData(treatmentQueryKeys.patient('org_test', TEST_PATIENT_ID)),
      ).toBeDefined(),
    );
    await user.click(screen.getByRole('button', { name: 'session recorded' }));
    await waitFor(() => expect(moves()).toEqual([[PEEL_ID, 'checkout']]));
  });

  it('never moves a visit back — one at the pharmacy stays there', async () => {
    visits.open = visitOf('treatment', 'pharmacy');
    await recorded('rx written');
    expect(moveFloorStage).not.toHaveBeenCalled();
  });
});
