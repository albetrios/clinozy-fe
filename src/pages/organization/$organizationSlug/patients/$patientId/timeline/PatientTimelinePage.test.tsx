import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import type { OrganizationPermission } from '@/core/types/permissions.ts';
import type { Role } from '@/shared/api/app/app-schema.ts';
import { fetchPersonAppointments } from '@/shared/api/app/appointments-api.ts';
import { listClinicalNotes } from '@/shared/api/app/clinical-notes-api.ts';
import { feedbackQueryKeys, listPatientFeedback } from '@/shared/api/app/feedback-api.ts';
import type {
  FeedbackItem,
  PatientCheckIn,
  PatientReview,
} from '@/shared/api/app/feedback-contracts.ts';
import type { VisitRecord } from '@/shared/api/app/visits-contracts.ts';
import { viewablePatientFileSections } from '@/shared/app/patient-file-sections.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { PRESET_CODES } from '@/tests/utils/app-preset-codes.ts';
import { patientFile, TEST_PATIENT_ID } from '@/tests/utils/patient-doubles.ts';

import {
  patientFileUrl,
  renderInPatientFile,
  resetPatientFile,
} from '../__tests__/integration/patient-file-test-router.tsx';
import { PatientTimelinePage } from './PatientTimelinePage.tsx';

// The bento, the timeline and the visit flow are their own suites': here they are stand-ins.
vi.mock('./components/OverviewBento/index.ts', () => ({
  OverviewBento: () => <div data-testid="overview-bento" />,
}));
vi.mock('./components/ActivityTimeline/index.ts', () => ({
  ActivityTimeline: () => <div data-testid="overview-activity" />,
}));
vi.mock('./components/VisitFlow/index.ts', () => ({
  VisitFlow: ({ visit }: { visit: VisitRecord }) => (
    <div data-testid="visit-flow">{visit.appointmentId}</div>
  ),
}));

/** The patient's open visit as its read answers — none until a test opens one. */
const visits = vi.hoisted(() => ({
  open: null as { appointmentId: string } | null,
  /** The open visits a link may name, by booking id (bug 187). */
  byId: {} as Record<string, { appointmentId: string }>,
  leaveFlow: vi.fn(),
}));
vi.mock('@/shared/hooks/useVisits/index.ts', async (importOriginal) => {
  const { useQuery } = await import('@tanstack/react-query');
  return {
    ...(await importOriginal<object>()),
    useOpenVisit: (patientId: string, appointmentId?: string) =>
      useQuery({
        queryKey: ['test', 'open-visit', patientId, appointmentId ?? null],
        // A named visit is that one or none — never the day's first.
        queryFn: async () =>
          appointmentId ? (visits.byId[appointmentId] ?? null) : visits.open,
        enabled: patientId !== '',
      }),
  };
});
vi.mock('../shared/hooks/useVisitFlowReturn/index.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useVisitFlowReturn: () => ({ leaveFlow: visits.leaveFlow }),
}));

/** The patient's check-ins and reviews as the server holds them (bug 165). */
const feedback = vi.hoisted(() => ({ items: [] as FeedbackItem[] }));
vi.mock('@/shared/api/app/feedback-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listPatientFeedback: vi.fn(async () => [...feedback.items]),
}));
// The person's bookings (`GET /app/appointments`) and the clinical notes: spies — a member who may
// not read them is never asked (bug 165).
vi.mock('@/shared/api/app/appointments-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPersonAppointments: vi.fn(async () => []),
}));
vi.mock('@/shared/api/app/clinical-notes-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listClinicalNotes: vi.fn(async () => []),
}));

const OVERVIEW = patientFileUrl(TEST_PATIENT_ID, '/timeline');
/** Priya's two visits today: the consultation, then the chemical peel (bug 187). */
const CONSULTATION_ID = 'appt_priyaconsult000000000';
const PEEL_ID = 'appt_priyapeel000000000000';

/** The Overview in Priya's file, then the URL `search` puts it at. */
async function openOverview(search: Record<string, string> = {}) {
  const view = renderInPatientFile(<PatientTimelinePage />, {
    file: patientFile(),
    section: 'timeline',
  });
  await act(() => view.router.navigate({ to: OVERVIEW, search }));
  return view;
}

/** Five stars on Google after a visit — as the server answers anyone who reads the file. */
function review(overrides: Partial<PatientReview> = {}): FeedbackItem {
  const record: PatientReview = {
    id: 'rev_google000000000000000',
    patientId: TEST_PATIENT_ID,
    appointmentId: 'appt_visit00000000000000',
    source: 'google',
    rating: 5,
    text: 'Lovely staff',
    link: null,
    fileKeys: [],
    date: '2026-10-01',
    needsAction: false,
    actions: [],
    createdAt: '2026-10-01T05:00:00.000Z',
    updatedAt: '2026-10-01T05:00:00.000Z',
    ...overrides,
  };
  return { kind: 'review', id: record.id, review: record };
}

/** A check-in as Marketing reads it: the server blanks its words (VC9). */
function blankedCheckIn(): FeedbackItem {
  const record: PatientCheckIn = {
    id: 'chk_visit0000000000000000',
    patientId: TEST_PATIENT_ID,
    appointmentId: null,
    treatmentId: null,
    context: null,
    feel: 'better',
    score: 7,
    scoreChange: null,
    followed: null,
    followedNote: null,
    currentState: null,
    nextPlan: null,
    nextOfferingIds: [],
    date: '2026-09-24',
    needsAction: false,
    actions: [],
    createdAt: '2026-09-24T05:00:00.000Z',
    updatedAt: '2026-09-24T05:00:00.000Z',
  };
  return { kind: 'checkIn', id: record.id, checkIn: record };
}

/** What a preset role opens of the file, as the layout works it out from its codes. */
function sectionsOf(role: Role) {
  const codes: readonly string[] = PRESET_CODES[role];
  const canCode = (code: string) => codes.includes(code);
  return viewablePatientFileSections({
    patients: canCode('patient:read'),
    billing: canCode('payment:read'),
    canCode,
  });
}

/** The Overview of Priya's file for a member holding the `role` preset's codes. */
async function openOverviewAs(role: Role) {
  const view = renderInPatientFile(<PatientTimelinePage />, {
    file: patientFile({
      feedback: { feel: 'better', score: 7, review: null, checkIns: 1, reviews: 1 },
    }),
    section: 'timeline',
    role,
    viewable: sectionsOf(role),
  });
  await act(() => view.router.navigate({ to: OVERVIEW }));
  await screen.findByTestId('overview-bento');
  return { ...view, user: userEvent.setup() };
}

/** Open the Feedback card and wait for its cards. */
async function openFeedback(user: ReturnType<typeof userEvent.setup>) {
  const card = await screen.findByTestId('feedback-card');
  await user.click(within(card).getByTestId('feedback-card-toggle'));
  await waitFor(() =>
    expect(within(card).queryByTestId('feedback-card-loading')).not.toBeInTheDocument(),
  );
  return card;
}

beforeEach(() => {
  feedback.items = [review(), blankedCheckIn()];
  vi.mocked(fetchPersonAppointments).mockClear();
  vi.mocked(listClinicalNotes).mockClear();
  visits.open = null;
  visits.byId = {};
  visits.leaveFlow.mockReset();
});
afterEach(() => resetPatientFile());

describe('PatientTimelinePage', () => {
  it('shows the bento, then the activity timeline, without a section header (H:4943)', async () => {
    const { container } = await openOverview();
    const section = await screen.findByTestId('patient-section-timeline');
    const bento = screen.getByTestId('overview-bento');
    const activity = screen.getByTestId('overview-activity');
    expect(section).toContainElement(bento);
    expect(
      bento.compareDocumentPosition(activity) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Overview' })).toHaveClass(
      'sr-only',
    );
    expect(screen.queryByTestId('patient-section-primary')).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows the visit flow in its place on `?visit=open` while a visit is open (L-49)', async () => {
    visits.open = { appointmentId: 'appt_open' };
    await openOverview({ visit: 'open' });
    expect(await screen.findByTestId('visit-flow')).toHaveTextContent('appt_open');
    expect(screen.queryByTestId('overview-bento')).not.toBeInTheDocument();
  });

  it('shows the visit the link names — the second of two open ones (bug 187)', async () => {
    visits.open = { appointmentId: CONSULTATION_ID };
    visits.byId = {
      [CONSULTATION_ID]: { appointmentId: CONSULTATION_ID },
      [PEEL_ID]: { appointmentId: PEEL_ID },
    };
    await openOverview({ visit: 'open', appointment: PEEL_ID, from: 'today' });
    expect(await screen.findByTestId('visit-flow')).toHaveTextContent(PEEL_ID);
  });

  it('opens each card’s own visit — two staff, two links (bug 187)', async () => {
    visits.open = { appointmentId: CONSULTATION_ID };
    visits.byId = {
      [CONSULTATION_ID]: { appointmentId: CONSULTATION_ID },
      [PEEL_ID]: { appointmentId: PEEL_ID },
    };
    const { router } = await openOverview({
      visit: 'open',
      appointment: CONSULTATION_ID,
    });
    expect(await screen.findByTestId('visit-flow')).toHaveTextContent(CONSULTATION_ID);
    await act(() =>
      router.navigate({ to: OVERVIEW, search: { visit: 'open', appointment: PEEL_ID } }),
    );
    await waitFor(() =>
      expect(screen.getByTestId('visit-flow')).toHaveTextContent(PEEL_ID),
    );
  });

  it.each([
    ['closed meanwhile', 'appt_closed000000000000000'],
    ['another patient’s (a hand-edited link)', 'appt_someoneelse0000000000'],
  ])(
    'never swaps a named visit %s for the open one — the link drops (bug 187)',
    async (_what, named) => {
      visits.open = { appointmentId: CONSULTATION_ID };
      const { router } = await openOverview({ visit: 'open', appointment: named });
      await waitFor(() => expect(router.state.location.search).toEqual({}));
      expect(await screen.findByTestId('overview-bento')).toBeInTheDocument();
      expect(screen.queryByTestId('visit-flow')).not.toBeInTheDocument();
    },
  );

  it('drops a `?visit=open` with no open visit and keeps the Overview — a link never starts one', async () => {
    const { router } = await openOverview({ visit: 'open', from: 'today' });
    await waitFor(() => expect(router.state.location.search).toEqual({}));
    expect(router.state.location.pathname).toBe(OVERVIEW);
    expect(await screen.findByTestId('overview-bento')).toBeInTheDocument();
    expect(screen.queryByTestId('visit-flow')).not.toBeInTheDocument();
    // A stale link from Today never bounces back to Today.
    expect(visits.leaveFlow).not.toHaveBeenCalled();
  });

  it('leaves the flow the way it came when the visit ends under it', async () => {
    visits.open = { appointmentId: 'appt_open' };
    const { queryClient } = await openOverview({ visit: 'open' });
    await screen.findByTestId('visit-flow');
    visits.open = null;
    await act(() => queryClient.invalidateQueries({ queryKey: ['test', 'open-visit'] }));
    await waitFor(() => expect(visits.leaveFlow).toHaveBeenCalledTimes(1));
  });

  describe('Feedback for members who log reviews but may not open Clinical notes (bug 165, VC9)', () => {
    it.each(['marketing', 'front_desk'] as const)(
      'shows the %s the Feedback card: the reviews with their words, and Log feedback',
      async (role) => {
        const { user } = await openOverviewAs(role);
        expect(sectionsOf(role)).not.toContain('overview');
        const card = await openFeedback(user);
        expect(await within(card).findByText(/Lovely staff/)).toBeInTheDocument();
        // How the patient feels is a medical detail (PF26): Marketing sees the review alone — no
        // check-in, no check-in count; the front desk, who reads medical details, both.
        const reviewsOnly = role === 'marketing';
        expect(within(card).getAllByTestId('feedback-card-item')).toHaveLength(
          reviewsOnly ? 1 : 2,
        );
        expect(within(card).getByTestId('feedback-card-toggle')).toHaveTextContent(
          reviewsOnly ? /^Feedback1 review$/ : /1 check-in · 1 review/,
        );
        expect(card.textContent.includes('Better')).toBe(!reviewsOnly);
        expect(within(card).getByTestId('feedback-card-log')).toBeInTheDocument();
        // Nothing of the clinical record is read.
        expect(listClinicalNotes).not.toHaveBeenCalled();
      },
    );

    it('asks Marketing for no bookings — it may not read them — and offers reviews only', async () => {
      const { user } = await openOverviewAs('marketing');
      await openFeedback(user);
      expect(fetchPersonAppointments).not.toHaveBeenCalled();
      await user.click(screen.getByTestId('feedback-card-log'));
      const picker = await screen.findByTestId('log-feedback-picker');
      expect(
        within(picker).getByTestId('log-feedback-picker-review-google'),
      ).toBeInTheDocument();
      expect(
        within(picker).queryByTestId('log-feedback-picker-check-in-visit'),
      ).not.toBeInTheDocument();
    });

    it.each([
      ['marketing', false],
      ['front_desk', true],
    ] as const)(
      'asks the %s for the check-ins only with medical-details read (%s) — PF26',
      async (role, checkIns) => {
        vi.mocked(listPatientFeedback).mockClear();
        const { user } = await openOverviewAs(role);
        await openFeedback(user);
        expect(listPatientFeedback).toHaveBeenCalledWith(TEST_PATIENT_ID, { checkIns });
        expect(listPatientFeedback).not.toHaveBeenCalledWith(TEST_PATIENT_ID, {
          checkIns: !checkIns,
        });
      },
    );

    it('names the review’s visit for the front desk, who reads the bookings', async () => {
      const { user } = await openOverviewAs('front_desk');
      await openFeedback(user);
      await waitFor(() => expect(fetchPersonAppointments).toHaveBeenCalled());
    });

    it('a chip opens Log a review over the Overview', async () => {
      const { user, router } = await openOverviewAs('marketing');
      await user.click(await screen.findByTestId('feedback-card-log'));
      await user.click(await screen.findByTestId('log-feedback-picker-review-google'));
      await waitFor(() =>
        expect(router.state.location.pathname).toBe(
          patientFileUrl(TEST_PATIENT_ID, '/reviews/create'),
        ),
      );
      expect(router.state.location.search).toEqual({
        from: 'timeline',
        source: 'google',
      });
    });

    it('shows both reviews two staff logged at once, once the reviews are read again', async () => {
      const { user, queryClient } = await openOverviewAs('front_desk');
      const card = await openFeedback(user);
      expect(within(card).getAllByTestId('feedback-card-item')).toHaveLength(2);
      feedback.items = [
        review({ id: 'rev_second00000000000000', text: 'Quick and kind' }),
        review({ id: 'rev_third000000000000000', text: 'Great result' }),
        ...feedback.items,
      ];
      // What a review's save refreshes (useCreateReview's keys).
      await act(() => queryClient.invalidateQueries({ queryKey: feedbackQueryKeys.all }));
      expect(await within(card).findByText(/Quick and kind/)).toBeInTheDocument();
      expect(within(card).getByText(/Great result/)).toBeInTheDocument();
      expect(within(card).getAllByTestId('feedback-card-item')).toHaveLength(4);
    });

    it.each(['therapist', 'doctor'] as const)(
      'leaves the %s’s card on Clinical notes — never a second one here',
      async (role) => {
        await openOverviewAs(role);
        expect(screen.queryByTestId('feedback-card')).not.toBeInTheDocument();
      },
    );

    it.each(['accountant', 'pharmacist'] as const)(
      'shows the %s, who holds no review code, no Feedback',
      async (role) => {
        await openOverviewAs(role);
        expect(screen.queryByTestId('feedback-card')).not.toBeInTheDocument();
      },
    );

    it('follows the codes when the role changes with the file open', async () => {
      await openOverviewAs('marketing');
      expect(await screen.findByTestId('feedback-card')).toBeInTheDocument();
      const withoutReviews = PRESET_CODES.marketing.filter(
        (code) => !code.startsWith('patient_review:'),
      ) as OrganizationPermission[];
      act(() => useOrganizationStore.getState().setPermissions(withoutReviews));
      await waitFor(() =>
        expect(screen.queryByTestId('feedback-card')).not.toBeInTheDocument(),
      );
    });
  });
});
