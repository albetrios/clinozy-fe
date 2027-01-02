import { useParams, useSearch } from '@tanstack/react-router';
import { useState } from 'react';

import { organizationAppointment } from '@/lib/routes/appointments-builders.ts';
import {
  organizationPatientEdit,
  organizationPatientSection,
} from '@/lib/routes/patient-file-builders.ts';
import { organizationPatients } from '@/lib/routes/patients-builders.ts';
import type {
  PatientFile,
  PatientNextVisit,
} from '@/shared/api/app/patient-file-contracts.ts';
import { isOpenVisit } from '@/shared/api/app/visits-api.ts';
import { appCommandNavigation } from '@/shared/app/app-command-targets.ts';
import { APP_SECTION_ROUTES } from '@/shared/app/app-home.ts';
import {
  PATIENT_FILE_DEFAULT_SECTION,
  type PatientFileSectionSlug,
} from '@/shared/app/patient-file-sections.ts';
import type { ChatHistoryTarget } from '@/shared/components/ChatColumn/index.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useAppNavigate } from '@/shared/hooks/useAppNavigate/index.ts';
import { usePersonAppointments } from '@/shared/hooks/useAppointments/index.ts';
import { useIsUncovered } from '@/shared/hooks/useIsStillAt/index.ts';
import { usePaymentAccess } from '@/shared/hooks/usePaymentAccess/index.ts';
import { useSingleFlight } from '@/shared/hooks/useSingleFlight/index.ts';
import { useOpenVisit, useStartVisit } from '@/shared/hooks/useVisits/index.ts';

import type { RailUpNextActions } from '../../components/PatientRail/index.ts';
import { validatePatientFileSearch } from '../../patient-id.search.ts';
import { usePatientFileActions } from '../../shared/hooks/usePatientFileActions/index.ts';
import { useReviewAccess } from '../../shared/hooks/useReviewAccess/index.ts';
import { feedbackSectionOf } from '../../shared/patient-feedback.ts';
import { usePatientFileContext } from '../../shared/patient-file-context.ts';

/**
 * Start visit (D18): checks in the patient's booking today, else books a walk-in, then opens the
 * flow — and after a walk-in names a booking still to come, whose Open goes to it in Appointments
 * (clinozy-be D3, D20). The walk-in's branch and doctor are `useStartVisit`'s to choose: a branch
 * the member works at (asked when it is not clear), and the patient's usual doctor, else the branch's default doctor, else a
 * member holding a doctor's role — never simply the first of the team (bugs 156, 162, 199).
 * Undefined — hidden — unless `shown`: the Overview is the member's, no visit is open and they may
 * move a booking.
 */
function useStartVisitAction({
  file,
  shown,
  onStarted,
  openBooking,
}: {
  file: PatientFile | undefined;
  shown: boolean;
  onStarted: () => void;
  openBooking: (appointmentId: string) => void;
}) {
  const start = useStartVisit({ openBooking });
  if (!(file && shown)) return undefined;
  const patientId = file.patient.id;
  return () => start.mutate({ patientId }, { onSuccess: onStarted });
}

/**
 * The sections that read an `appointment` search key of their own — Photos' visit filter
 * (`images.search.ts`). The visit the flow was on is not carried to them: it would change what
 * they show (bug 187). The feedback drawers read one too, but they are no section.
 */
const SECTIONS_WITH_OWN_APPOINTMENT: readonly PatientFileSectionSlug[] = ['images'];

/**
 * The visit the flow was on, as the link keeps it (bug 187) — none on a section whose
 * `appointment` is its own (Photos' visit filter).
 */
function flowVisitOf(
  section: PatientFileSectionSlug | null | undefined,
  appointment: string | undefined,
): string | undefined {
  return section && SECTIONS_WITH_OWN_APPOINTMENT.includes(section)
    ? undefined
    : appointment;
}

/** The search a section opens with: the flow's visit, unless the section reads that key itself. */
function sectionSearch(
  target: PatientFileSectionSlug,
  flowVisit: string | undefined,
): { appointment?: string } {
  return flowVisit && !SECTIONS_WITH_OWN_APPOINTMENT.includes(target)
    ? { appointment: flowVisit }
    : {};
}

/**
 * "Visit in progress · Resume" (bug 187, VC12): back to the open visit the link names
 * (`appointment`, kept from section to section); else, the press reads the person's bookings
 * afresh — a second visit checked in on another device counts — and goes back to the one open
 * visit or, with more than one open, to Today, where each visit has its own card: never silently
 * the first (a choice in the file bar would be a new control and new words). A count that cannot be
 * read goes to Today too. One press, one navigation while the read runs (`busy`). Undefined while
 * no visit is open.
 */
function useResume({
  patientId,
  named,
  toFlow,
  toToday,
}: {
  patientId: string;
  named: string | undefined;
  toFlow: (appointmentId: string) => void;
  toToday: () => void;
}): { resume?: () => void; busy: boolean } {
  const { file } = usePatientFileContext();
  const first = useOpenVisit(patientId).data ?? null;
  const namedVisit = useOpenVisit(named ? patientId : '', named).data ?? null;
  const contactId = file?.patient.contactId;
  // Read only on a press — the Visits section's read, asked again whatever its cache says.
  const bookings = usePersonAppointments(contactId, {
    enabled: false,
    notifyOnError: false,
  });
  const once = useSingleFlight();
  const [busy, setBusy] = useState(false);
  if (namedVisit) return { resume: () => toFlow(namedVisit.appointmentId), busy: false };
  if (!first) return { busy: false };
  const countAndGo = async () => {
    if (!contactId) {
      toFlow(first.appointmentId);
      return;
    }
    setBusy(true);
    try {
      const fresh = await bookings.refetch();
      // The one open-visit rule — the visit read's.
      const open = (fresh.data ?? []).filter((booking) =>
        isOpenVisit({ status: booking.status, appointment_date: booking.date }),
      );
      if (fresh.isError || open.length > 1) toToday();
      else toFlow(first.appointmentId);
    } finally {
      setBusy(false);
    }
  };
  return { resume: () => void once('resume', countAndGo), busy };
}

/** Where the file's own links go — each hidden (undefined) when the member can't. */
export interface PatientFileNavigation {
  openSection: (section: PatientFileSectionSlug) => void;
  /** Back to the Patients list (the Back button, the breadcrumb, Esc). */
  backToList: () => void;
  /**
   * "Start visit" (D18): the patient's open visit, else a new one — today's
   * booking checked in when it is not yet — and the flow on the Overview
   * (`timeline?visit=open`). Hidden while a visit is open.
   */
  startVisit?: () => void;
  /**
   * "Visit in progress · Resume": back to the flow on the open visit it names (bug 187) — while a
   * visit is open and the flow isn't showing.
   */
  resumeVisit?: () => void;
  /** Resume is reading the bookings before it goes — the button shows busy (bug 187). */
  resuming: boolean;
  /** The rail's "Edit contact" → `edit/` over this section (A-F1). */
  editContact?: () => void;
  /**
   * The rail's Up next: Book / Reschedule, Collect, Feedback — the Feedback row opens the section
   * with the member's Feedback card: Clinical notes, or the Overview for a member who logs reviews
   * but may not open Clinical notes (bug 165, VC9).
   */
  railActions: RailUpNextActions;
  /** A history chip in the Activity column: the appointment or the section. */
  openHistory: (target: ChatHistoryTarget) => void;
  /** "Book an appointment" in the Activity column. */
  bookAppointment?: () => void;
}

/**
 * The patient file's links (KICKOFF §6.6): its sections, the Patients list,
 * Edit patient over the open section, and the drawers of other rooms —
 * the appointment form (new for this patient's person, or the next visit to
 * reschedule) and Receive payment for her (the rail's Collect,
 * `payment:create`) — each keeping the file behind it through `from` (§4, AMBER
 * A-P1). Each is left out when access says no.
 */
export function usePatientFileNavigation(): PatientFileNavigation {
  const navigate = useAppNavigate();
  const { organizationSlug = '' } = useParams({ strict: false });
  const rawSearch: Record<string, unknown> = useSearch({ strict: false });
  const search = validatePatientFileSearch(rawSearch);
  const { patientId, file, section, viewable } = usePatientFileContext();
  const access = useAppAccess();
  const money = usePaymentAccess();
  const actions = usePatientFileActions();
  const reviews = useReviewAccess();
  const openVisit = useOpenVisit(patientId).data ?? null;
  // The visit the flow was on (bug 187): kept from section to section, so Resume finds it again.
  const flowVisit = flowVisitOf(section, search.appointment);
  const feedbackSection = feedbackSectionOf(viewable, reviews);
  const isInFile = useIsUncovered(
    `/organization/${organizationSlug}/patients/${patientId}`,
  );
  const flowShowing = section === PATIENT_FILE_DEFAULT_SECTION && search.visit === 'open';
  // The flow on a visit (bug 187): Resume names the open visit; Start visit, the one it opened.
  const toFlow = (appointmentId?: string) =>
    void navigate({
      ...organizationPatientSection(
        organizationSlug,
        patientId,
        PATIENT_FILE_DEFAULT_SECTION,
      ),
      search: appointmentId
        ? { visit: 'open', appointment: appointmentId }
        : { visit: 'open' },
    });
  const referrer = section ? `patients/${patientId}/${section}` : null;
  const from = referrer ? { from: referrer } : {};
  const can = (area: 'patients' | 'appointments', action: 'create' | 'edit') =>
    access.isResolved && access.can(area, action);

  const openSection = (target: PatientFileSectionSlug) =>
    void navigate({
      ...organizationPatientSection(organizationSlug, patientId, target),
      search: sectionSearch(target, flowVisit),
    });
  const resumeAction = useResume({
    patientId,
    named: flowVisit,
    toFlow,
    toToday: () =>
      void navigate({ to: APP_SECTION_ROUTES.today, params: { organizationSlug } }),
  });
  const book = () =>
    void navigate(
      appCommandNavigation('newAppointment', {
        organizationSlug,
        referrer,
        // The booking is the person's (`who=` a contact id).
        search: file ? { who: file.patient.contactId } : {},
      }),
    );
  const collect = () =>
    void navigate(
      appCommandNavigation('newReceipt', {
        organizationSlug,
        referrer,
        search: { patient: patientId },
      }),
    );
  const editContact = () =>
    void navigate({
      ...organizationPatientEdit(organizationSlug, patientId),
      search: section ? { from: section } : {},
    });
  const openHistory = (target: ChatHistoryTarget) => {
    if (target.kind === 'patientFile') {
      openSection(target.section);
      return;
    }
    void navigate({
      ...organizationAppointment(organizationSlug, target.appointmentId),
      search: from,
    });
  };
  const canBook = can('appointments', 'create');
  const bookOrReschedule = (next: PatientNextVisit | null) =>
    next ? actions.reschedule(next) : book();

  // Each action is left undefined — a hidden control — when the member can't.
  return {
    openSection,
    backToList: () => void navigate(organizationPatients(organizationSlug)),
    startVisit: useStartVisitAction({
      file,
      shown:
        viewable.includes(PATIENT_FILE_DEFAULT_SECTION) &&
        !openVisit &&
        can('appointments', 'edit'),
      onStarted: () => {
        if (isInFile()) toFlow();
      },
      openBooking: (appointmentId) =>
        void navigate({
          ...organizationAppointment(organizationSlug, appointmentId),
          search: from,
        }),
    }),
    resumeVisit: flowShowing ? undefined : resumeAction.resume,
    resuming: resumeAction.busy,
    editContact: can('patients', 'edit') ? editContact : undefined,
    railActions: {
      onBook: canBook ? bookOrReschedule : undefined,
      onCollect: money.canCreate ? collect : undefined,
      onFeedback: feedbackSection ? () => openSection(feedbackSection) : undefined,
    },
    openHistory,
    bookAppointment: canBook ? book : undefined,
  };
}
