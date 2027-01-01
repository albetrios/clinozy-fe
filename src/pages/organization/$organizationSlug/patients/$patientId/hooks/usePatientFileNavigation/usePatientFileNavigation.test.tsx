import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OrganizationPermission } from '@/core/types/permissions.ts';
import { appToday } from '@/shared/api/app/app-time.ts';
import {
  appointmentQueryKeys,
  fetchPersonAppointments,
} from '@/shared/api/app/appointments-api.ts';
import type { AppointmentRow } from '@/shared/api/app/appointments-contracts.ts';
import { fetchTeamDirectory } from '@/shared/api/app/directory-api.ts';
import type { PatientNextVisit } from '@/shared/api/app/patient-file-contracts.ts';
import { viewablePatientFileSections } from '@/shared/app/patient-file-sections.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { useUIStore } from '@/shared/store/useUIStore/index.ts';
import {
  appointmentRow,
  DOCTOR_NISHA,
  teamDoctor,
} from '@/tests/utils/appointment-doubles.ts';
import {
  patientFile,
  patientRecord,
  TEST_CONTACT_ID,
  TEST_PATIENT_ID,
} from '@/tests/utils/patient-doubles.ts';
import { shownLocation } from '@/tests/utils/shown-location.ts';

import {
  renderInPatientFile,
  resetPatientFile,
} from '../../__tests__/integration/patient-file-test-router.tsx';
import { usePatientFileNavigation } from './usePatientFileNavigation.ts';

// The open visit (today's checked-in booking) and Start visit over an in-memory booking —
// their own reads and writes are `useVisits`' to test.
const visits = vi.hoisted(() => ({
  open: null as { appointmentId: string } | null,
  /** The open visits a link may name, by booking id (bug 187). */
  byId: {} as Record<string, { appointmentId: string }>,
  /** The person's bookings — the Visits section's read, which counts the open visits. */
  bookings: [] as AppointmentRow[],
  start: (() => undefined) as (vars: {
    patientId: string;
    doctorId?: string | null;
  }) => void,
}));
vi.mock('@/shared/hooks/useVisits/index.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  // A named visit is that one while it is open, or none — never the day's first.
  useOpenVisit: (patientId: string, appointmentId?: string) => {
    if (patientId === '') return { data: undefined };
    return { data: appointmentId ? (visits.byId[appointmentId] ?? null) : visits.open };
  },
  useStartVisit: () => ({
    mutate: (
      vars: { patientId: string; doctorId?: string | null },
      options?: { onSuccess?: () => void },
    ) => {
      visits.start(vars);
      visits.open = { appointmentId: 'appt_priya000000000000000' };
      options?.onSuccess?.();
    },
  }),
}));

vi.mock('@/shared/api/app/appointments-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPersonAppointments: vi.fn(async () => visits.bookings),
}));

// The team: its first member by name is the accountant (bug 156 / 199).
const ACCOUNTANT = teamDoctor({
  id: 'mem_accountant0000000000',
  name: 'Aarti Accountant',
  initials: 'AA',
});
vi.mock('@/shared/api/app/directory-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchTeamDirectory: vi.fn(),
}));

// What she owes, for the Add menu's Payment — its own reads are `useInvoices`' to test.
vi.mock('@/shared/api/app/invoices-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchInvoiceTotals: vi.fn(async () => ({ due: 100, paid: 0, count: 1 })),
}));

const FILE = `/organization/acme/patients/${TEST_PATIENT_ID}`;
const NEXT: PatientNextVisit = {
  appointmentId: 'appt_next00000000000000000',
  date: '2026-10-10',
  startTime: '11:00',
  serviceLabel: 'Hydrafacial',
};

/** Each link as a button; a hidden one is left out. */
function NavigationProbe() {
  const navigation = usePatientFileNavigation();
  const links: Record<string, (() => void) | undefined> = {
    reports: () => navigation.openSection('reports'),
    images: () => navigation.openSection('images'),
    list: navigation.backToList,
    startVisit: navigation.startVisit,
    resumeVisit: navigation.resumeVisit,
    editContact: navigation.editContact,
    book: navigation.railActions.onBook && (() => navigation.railActions.onBook?.(null)),
    reschedule:
      navigation.railActions.onBook && (() => navigation.railActions.onBook?.(NEXT)),
    feedback: navigation.railActions.onFeedback,
    collect: navigation.railActions.onCollect,
    historySection: () =>
      navigation.openHistory({
        kind: 'patientFile',
        patientId: TEST_PATIENT_ID,
        section: 'invoices',
      }),
    historyVisit: () =>
      navigation.openHistory({
        kind: 'appointment',
        appointmentId: 'appt_old000000000000000000',
      }),
    bookAppointment: navigation.bookAppointment,
  };
  return (
    <div>
      {Object.entries(links).map(([name, run]) =>
        run ? (
          <button key={name} type="button" onClick={run}>
            {name}
          </button>
        ) : null,
      )}
    </div>
  );
}

/** Click a link, then return where it went (the probe unmounts). */
async function follow(
  name: string,
  options: Parameters<typeof renderInPatientFile>[1] = {},
) {
  const user = userEvent.setup();
  const { router, unmount } = renderInPatientFile(<NavigationProbe />, {
    file: patientFile(),
    ...options,
  });
  const start = shownLocation(router).href;
  await user.click(await screen.findByRole('button', { name }));
  await waitFor(() => expect(shownLocation(router).href).not.toBe(start));
  // Where it went as the URL bar shows it; `page` is the router's page behind.
  const { pathname, search } = shownLocation(router);
  const page = router.state.location.pathname;
  unmount();
  return { pathname, search, page };
}

/** End View-as: the member signed in, holding exactly these codes. */
function signedInWith(codes: OrganizationPermission[]) {
  act(() => {
    useUIStore.setState({ previewRole: null });
    useOrganizationStore.getState().setPermissions(['organization:read', ...codes]);
  });
}

beforeEach(() => {
  visits.open = null;
  visits.byId = {};
  visits.bookings = [];
  visits.start = vi.fn();
  vi.mocked(fetchTeamDirectory).mockResolvedValue([ACCOUNTANT, DOCTOR_NISHA]);
});

/** Priya's two visits today, both checked in (bug 187): the consultation, then the peel. */
const CONSULTATION_ID = 'appt_priyaconsult000000000';
const PEEL_ID = 'appt_priyapeel000000000000';
const checkedInToday = (id: string) =>
  appointmentRow({ id, status: 'checked_in', date: appToday() });

/** Click a link in the file at `section`, opened by a link that carries `search`. */
async function clickAt(
  name: string,
  {
    section,
    search,
  }: { section: 'images' | 'reports' | 'visits'; search: Record<string, string> },
) {
  const user = userEvent.setup();
  const view = renderInPatientFile(<NavigationProbe />, { file: patientFile(), section });
  await act(() => view.router.navigate({ to: `${FILE}/${section}`, search }));
  await user.click(await screen.findByRole('button', { name }));
  return view;
}
afterEach(() => {
  resetPatientFile();
});

describe('usePatientFileNavigation', () => {
  it('opens a section and goes back to the list', async () => {
    expect((await follow('reports')).pathname).toBe(`${FILE}/reports`);
    expect((await follow('list')).pathname).toBe('/organization/acme/patients');
  });

  it('starts a visit and opens its flow on the Overview (D18)', async () => {
    const started = await follow('startVisit');
    expect(visits.start).toHaveBeenCalledWith(
      expect.objectContaining({ patientId: TEST_PATIENT_ID }),
    );
    expect(started.pathname).toBe(`${FILE}/timeline`);
    expect(started.search).toEqual({ visit: 'open' });
  });

  it('leaves the walk-in’s doctor to Start visit — never the first of the team (bug 156)', async () => {
    // No usual doctor, and the team's first member by name is the accountant: the file names no
    // doctor, and Start visit chooses (usual → branch default → a doctor), never the accountant.
    await follow('startVisit');
    expect(visits.start).toHaveBeenLastCalledWith({ patientId: TEST_PATIENT_ID });

    visits.open = null;
    await follow('startVisit', {
      file: patientFile({ patient: patientRecord({ doctorId: DOCTOR_NISHA.id }) }),
    });
    expect(visits.start).toHaveBeenLastCalledWith({ patientId: TEST_PATIENT_ID });
  });

  it('offers Resume instead of Start visit while a visit is open, on that visit (bug 187)', async () => {
    visits.open = { appointmentId: 'appt_priya000000000000000' };
    const { unmount } = renderInPatientFile(<NavigationProbe />, {
      file: patientFile(),
      section: 'visits',
    });
    expect(
      await screen.findByRole('button', { name: 'resumeVisit' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'startVisit' })).not.toBeInTheDocument();
    unmount();

    const resumed = await follow('resumeVisit', { section: 'invoices' });
    expect(resumed.pathname).toBe(`${FILE}/timeline`);
    // Resume names the visit it resumes (bug 187): a reload keeps the same one.
    expect(resumed.search).toEqual({
      visit: 'open',
      appointment: 'appt_priya000000000000000',
    });
  });

  it('offers no Start visit to a member who can’t open the Overview', async () => {
    renderInPatientFile(<NavigationProbe />, {
      file: patientFile(),
      section: 'visits',
      viewable: ['visits', 'invoices'],
    });
    await screen.findByRole('button', { name: 'list' });
    expect(screen.queryByRole('button', { name: 'startVisit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'feedback' })).not.toBeInTheDocument();
  });

  it('opens Edit patient over the open section (A-F1)', async () => {
    const location = await follow('editContact', { section: 'prescriptions' });
    expect(location.pathname).toBe(`${FILE}/edit`);
    expect(location.search).toEqual({ from: 'prescriptions' });
  });

  it('books a new visit for the patient’s person, or reschedules the next one, keeping the file', async () => {
    const book = await follow('book');
    expect(book.pathname).toBe('/organization/acme/appointments/create');
    // The booking is the person's: `who=` their contact id.
    expect(book.search).toEqual({
      who: TEST_CONTACT_ID,
      from: `patients/${TEST_PATIENT_ID}/visits`,
    });

    const reschedule = await follow('reschedule');
    expect(reschedule.pathname).toBe(
      '/organization/acme/appointments/appt_next00000000000000000',
    );
    expect(reschedule.search).toEqual({
      mode: 'reschedule',
      from: `patients/${TEST_PATIENT_ID}/visits`,
    });
  });

  it('keeps the file behind the booking and the reschedule (A-P1)', async () => {
    // The file's `from` (`patients/pat_…/visits`) names the page the drawer opens over.
    expect((await follow('book')).page).toBe(`${FILE}/visits`);
    expect((await follow('reschedule')).page).toBe(`${FILE}/visits`);
  });

  it('books from the Activity column for the person too', async () => {
    const book = await follow('bookAppointment', { section: 'overview' });
    expect(book.pathname).toBe('/organization/acme/appointments/create');
    expect(book.search).toEqual({
      who: TEST_CONTACT_ID,
      from: `patients/${TEST_PATIENT_ID}/overview`,
    });
  });

  it('books with no person while the file is still loading', async () => {
    const book = await follow('book', { file: undefined });
    expect(book.pathname).toBe('/organization/acme/appointments/create');
    expect(book.search).not.toHaveProperty('who');
  });

  it('opens Feedback on Clinical notes', async () => {
    expect((await follow('feedback')).pathname).toBe(`${FILE}/overview`);
  });

  it.each(['front_desk', 'marketing'] as const)(
    'opens the %s’s Feedback on the Overview — Clinical notes stay shut (bug 165, VC9)',
    async (role) => {
      const location = await follow('feedback', {
        role,
        section: 'packages',
        viewable: viewablePatientFileSections({
          patients: true,
          billing: role === 'front_desk',
          canCode: (code) => code !== 'patient:clinical_record:read',
        }).filter((section) => section !== 'overview'),
      });
      expect(location.pathname).toBe(`${FILE}/timeline`);
    },
  );

  it('keeps the visit the flow was on from section to section (bug 187)', async () => {
    visits.open = { appointmentId: CONSULTATION_ID };
    visits.byId = {
      [CONSULTATION_ID]: { appointmentId: CONSULTATION_ID },
      [PEEL_ID]: { appointmentId: PEEL_ID },
    };
    const { router } = await clickAt('reports', {
      section: 'visits',
      search: { appointment: PEEL_ID },
    });
    await waitFor(() => expect(router.state.location.pathname).toBe(`${FILE}/reports`));
    expect(router.state.location.search).toEqual({ appointment: PEEL_ID });
  });

  it('opens Photos unfiltered from a named visit — its own visit filter is not the flow’s (bug 187)', async () => {
    visits.open = { appointmentId: CONSULTATION_ID };
    visits.byId = { [PEEL_ID]: { appointmentId: PEEL_ID } };
    const { router } = await clickAt('images', {
      section: 'reports',
      search: { appointment: PEEL_ID },
    });
    await waitFor(() => expect(router.state.location.pathname).toBe(`${FILE}/images`));
    expect(router.state.location.search).toEqual({});
  });

  it('never takes Photos’ visit filter for the flow’s visit (bug 187)', async () => {
    visits.open = { appointmentId: CONSULTATION_ID };
    visits.byId = {
      [CONSULTATION_ID]: { appointmentId: CONSULTATION_ID },
      [PEEL_ID]: { appointmentId: PEEL_ID },
    };
    visits.bookings = [checkedInToday(CONSULTATION_ID)];
    const { router } = await clickAt('reports', {
      section: 'images',
      search: { appointment: PEEL_ID },
    });
    await waitFor(() => expect(router.state.location.pathname).toBe(`${FILE}/reports`));
    expect(router.state.location.search).toEqual({});
  });

  it('resumes the visit the link names, not the day’s first (bug 187)', async () => {
    visits.open = { appointmentId: CONSULTATION_ID };
    visits.byId = {
      [CONSULTATION_ID]: { appointmentId: CONSULTATION_ID },
      [PEEL_ID]: { appointmentId: PEEL_ID },
    };
    visits.bookings = [checkedInToday(CONSULTATION_ID), checkedInToday(PEEL_ID)];
    // A section the visit was kept to (Reports) — Resume goes back to it.
    const { router } = await clickAt('resumeVisit', {
      section: 'reports',
      search: { appointment: PEEL_ID },
    });
    await waitFor(() => expect(router.state.location.pathname).toBe(`${FILE}/timeline`));
    expect(router.state.location.search).toEqual({ visit: 'open', appointment: PEEL_ID });
  });

  it('sends Resume to Today when two visits are open and none is named — never a silent pick (bug 187)', async () => {
    visits.open = { appointmentId: CONSULTATION_ID };
    visits.bookings = [checkedInToday(CONSULTATION_ID), checkedInToday(PEEL_ID)];
    const location = await follow('resumeVisit', { section: 'images' });
    expect(location.pathname).toBe('/organization/acme/today');
  });

  it('counts the open visits afresh on Resume — one checked in elsewhere since counts (bug 187)', async () => {
    visits.open = { appointmentId: CONSULTATION_ID };
    const user = userEvent.setup();
    // What the device read of her bookings before: one visit checked in.
    visits.bookings = [checkedInToday(CONSULTATION_ID)];
    const { router, queryClient } = renderInPatientFile(<NavigationProbe />, {
      file: patientFile(),
      section: 'reports',
    });
    await queryClient.fetchQuery({
      queryKey: appointmentQueryKeys.person(
        useOrganizationStore.getState().organizationId,
        TEST_CONTACT_ID,
      ),
      queryFn: async () => [...visits.bookings],
      staleTime: Infinity,
    });
    const resume = await screen.findByRole('button', { name: 'resumeVisit' });
    // Meanwhile a second visit is checked in on another device.
    visits.bookings = [checkedInToday(CONSULTATION_ID), checkedInToday(PEEL_ID)];
    vi.mocked(fetchPersonAppointments).mockClear();
    // A double press reads once and goes once.
    await user.dblClick(resume);
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/organization/acme/today'),
    );
    expect(fetchPersonAppointments).toHaveBeenCalledOnce();
  });

  it('resumes the one open visit after counting it (bug 187)', async () => {
    visits.open = { appointmentId: CONSULTATION_ID };
    visits.bookings = [checkedInToday(CONSULTATION_ID)];
    const location = await follow('resumeVisit', { section: 'images' });
    expect(location.pathname).toBe(`${FILE}/timeline`);
    expect(location.search).toEqual({ visit: 'open', appointment: CONSULTATION_ID });
  });

  it('resumes the one open visit when the named one has closed (bug 187)', async () => {
    visits.open = { appointmentId: CONSULTATION_ID };
    visits.bookings = [checkedInToday(CONSULTATION_ID)];
    const { router } = await clickAt('resumeVisit', {
      section: 'reports',
      search: { appointment: PEEL_ID },
    });
    await waitFor(() => expect(router.state.location.pathname).toBe(`${FILE}/timeline`));
    expect(router.state.location.search).toEqual({
      visit: 'open',
      appointment: CONSULTATION_ID,
    });
  });

  it('collects from her in Receive payment over the open section (A-P1)', async () => {
    const collect = await follow('collect', { section: 'invoices' });
    expect(collect.pathname).toBe('/organization/acme/payments/receive');
    expect(collect.search).toEqual({
      patient: TEST_PATIENT_ID,
      from: `patients/${TEST_PATIENT_ID}/invoices`,
    });
    expect(collect.page).toBe(`${FILE}/invoices`);
  });

  it('follows a history chip to the section or the appointment', async () => {
    expect((await follow('historySection')).pathname).toBe(`${FILE}/invoices`);
    const visit = await follow('historyVisit');
    expect(visit.pathname).toBe(
      '/organization/acme/appointments/appt_old000000000000000000',
    );
    expect(visit.search).toEqual({ from: `patients/${TEST_PATIENT_ID}/visits` });
  });

  it('leaves out what an Accountant can’t do (Q-F1, A-F14)', async () => {
    renderInPatientFile(<NavigationProbe />, {
      file: patientFile(),
      role: 'accountant',
      section: 'invoices',
      viewable: viewablePatientFileSections({ patients: false, billing: true }),
    });
    await screen.findByRole('button', { name: 'historySection' });
    for (const hidden of ['startVisit', 'editContact', 'book', 'feedback']) {
      expect(screen.queryByRole('button', { name: hidden })).not.toBeInTheDocument();
    }
  });

  it('asks a signed-in member’s own codes for Edit contact and Book', async () => {
    renderInPatientFile(<NavigationProbe />, { file: patientFile() });
    await screen.findByRole('button', { name: 'editContact' });

    signedInWith(['patient:read']);
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'editContact' }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('button', { name: 'book' })).not.toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'collect' })).not.toBeInTheDocument();

    signedInWith(['patient:read', 'patient:update', 'appointment:create']);
    expect(
      await screen.findByRole('button', { name: 'editContact' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'book' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'bookAppointment' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'collect' })).not.toBeInTheDocument();

    signedInWith(['patient:read', 'payment:create']);
    expect(await screen.findByRole('button', { name: 'collect' })).toBeInTheDocument();
  });
});
