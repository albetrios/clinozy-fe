import { useParams } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

import { organizationAppointment } from '@/lib/routes/appointments-builders.ts';
import {
  organizationPatientSection,
  organizationPrescriptionCreate,
  organizationReportCreate,
  organizationTreatmentCreate,
} from '@/lib/routes/patient-file-builders.ts';
import type { Tone } from '@/shared/api/app/app-schema.ts';
import type { PatientNextVisit } from '@/shared/api/app/patient-file-contracts.ts';
import { patientName } from '@/shared/api/app/patients-contracts.ts';
import { appCommandNavigation } from '@/shared/app/app-command-targets.ts';
import {
  passesPatientFileGate,
  type PatientFileSectionSlug,
} from '@/shared/app/patient-file-sections.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useAppNavigate } from '@/shared/hooks/useAppNavigate/index.ts';
import { useInvoiceTotals } from '@/shared/hooks/useInvoices/index.ts';
import { usePaymentAccess } from '@/shared/hooks/usePaymentAccess/index.ts';
import {
  type AppIcon,
  Calendar,
  Camera,
  ClipboardList,
  FileIcon,
  MessageSquare,
  Receipt,
  Sparkles,
  Wallet,
} from '@/shared/icons/index.ts';
import { notify } from '@/shared/notify/index.ts';

import { usePatientFileContext } from '../../patient-file-context.ts';
import {
  PATIENT_FILE_ACTIONS_KEYS,
  PATIENT_FILE_ACTIONS_NS,
} from './patient-file-actions.constants.ts';

/** The Add-to-record menu's items, in its order (H:4865; `patient-file.md:267`). */
export const PATIENT_ADD_ITEMS = [
  'prescription',
  'treatment',
  'invoice',
  'payment',
  'photo',
  'appointment',
  'report',
  'note',
] as const;

/** One Add-to-record item. */
export type PatientAddItemId = (typeof PATIENT_ADD_ITEMS)[number];

/** Each item's 26px tile: its tone and icon (H:4865; `patient-file.md:427`). */
export const PATIENT_ADD_ITEM_LOOK: Readonly<
  Record<PatientAddItemId, { tone: Tone; icon: AppIcon }>
> = {
  prescription: { tone: 'sage', icon: FileIcon },
  treatment: { tone: 'lav', icon: Sparkles },
  invoice: { tone: 'butter', icon: Receipt },
  payment: { tone: 'mint', icon: Wallet },
  photo: { tone: 'blush', icon: Camera },
  appointment: { tone: 'sky', icon: Calendar },
  report: { tone: 'stone', icon: ClipboardList },
  note: { tone: 'stone', icon: MessageSquare },
};

/** An item the member may use, with what picking it does. */
export interface PatientAddItem {
  id: PatientAddItemId;
  tone: Tone;
  icon: AppIcon;
  run: () => void;
}

/**
 * Each section's split primary "New …" (H:4746–4764; `patient-file.md:512`):
 * the Add-menu item it runs. Overview, Clinical notes, Packages (a package
 * comes from its invoice — G4) and Team notes have none.
 */
export const SECTION_PRIMARY_ITEM: Readonly<
  Partial<Record<PatientFileSectionSlug, PatientAddItemId>>
> = {
  visits: 'appointment',
  prescriptions: 'prescription',
  treatments: 'treatment',
  images: 'photo',
  reports: 'report',
  invoices: 'invoice',
  payments: 'payment',
};

/** What the file's add actions read: the access in force and the open file. */
export interface PatientFileActions {
  /** The items the member may use (each checks its own permission; Q-F: none hides "+"). */
  items: PatientAddItem[];
  /** The item a section's "New …" runs, when the section has one the member may use. */
  primaryFor: (section: PatientFileSectionSlug) => PatientAddItem | null;
  /**
   * Move a booked visit: the appointment form in `mode=reschedule`, the file
   * behind it (`from`) — the rail's Up next and the Overview's Visits card.
   */
  reschedule: (visit: Pick<PatientNextVisit, 'appointmentId'>) => void;
}

/**
 * The patient file's add actions (KICKOFF §6.6 Add-to-record menu; the
 * sections' split "New …"): each item checks its own permission — the
 * Rx and treatment gates (the member's `patient_prescription:create` /
 * `patient_treatment:create`), `payment:create` for an invoice or a payment,
 * appointments create for a booking, patients create for a note, and for a
 * photo or a report patients edit AND the member opening Photos / Reports
 * (their clinical-record read — the section and the server's `POST` both ask
 * for it, P14) — and runs its action: the record's drawer, the Invoice
 * drawer or Receive payment keeping the file behind it (`from`, §4), the
 * appointment form for this patient's person, or the section. Payment, when the
 * server says she owes nothing (`meta.due_total`), says so instead.
 */
export function usePatientFileActions(): PatientFileActions {
  const { t } = useTranslation(PATIENT_FILE_ACTIONS_NS);
  const navigate = useAppNavigate();
  const { organizationSlug = '' } = useParams({ strict: false });
  const { patientId, file, section, viewable, photos } = usePatientFileContext();
  const access = useAppAccess();
  const money = usePaymentAccess();
  // What she owes, for Payment's "Nothing due" — read only by a member who records and reads money.
  const totals = useInvoiceTotals(
    money.canCreate && money.canRead ? { patientId } : null,
  );
  const referrer = section ? `patients/${patientId}/${section}` : null;

  const can = (area: 'patients' | 'appointments', action: 'create' | 'edit') =>
    access.isResolved && access.can(area, action);
  const passes = (gate: 'prescriptions' | 'treatments') =>
    access.isResolved && passesPatientFileGate(access, gate);
  // An item that lands in a section is offered only to a member who may open it — else the
  // section guard sends the click back to the first section, and nothing happens (QA-05).
  const opens = (target: PatientFileSectionSlug) => viewable.includes(target);

  const openSection = (target: PatientFileSectionSlug) => () =>
    void navigate(organizationPatientSection(organizationSlug, patientId, target));
  const go = (navigation: ReturnType<typeof appCommandNavigation>) =>
    void navigate(navigation);

  const actions: Record<PatientAddItemId, { allowed: boolean; run: () => void }> = {
    prescription: {
      allowed: passes('prescriptions'),
      run: () =>
        void navigate(organizationPrescriptionCreate(organizationSlug, patientId)),
    },
    treatment: {
      allowed: passes('treatments'),
      run: () => void navigate(organizationTreatmentCreate(organizationSlug, patientId)),
    },
    invoice: {
      allowed: money.canCreate,
      run: () =>
        go(
          appCommandNavigation('newInvoice', {
            organizationSlug,
            referrer,
            search: { type: 'clinic', patient: patientId },
          }),
        ),
    },
    payment: {
      allowed: money.canCreate,
      run: () => {
        if (totals.data?.due === 0) {
          notify.info(
            t(
              totals.data.ownBranchesOnly
                ? PATIENT_FILE_ACTIONS_KEYS.nothingDueAtYourBranch
                : PATIENT_FILE_ACTIONS_KEYS.nothingDue,
              { name: file ? patientName(file.patient) : '' },
            ),
          );
          return;
        }
        go(
          appCommandNavigation('newReceipt', {
            organizationSlug,
            referrer,
            search: { patient: patientId },
          }),
        );
      },
    },
    photo: {
      // `POST …/images` asks patient:update + patient:clinical_record:read (P14).
      allowed: can('patients', 'edit') && opens('images'),
      // The picker first, inside the click — the browser opens it only there.
      run: () => {
        photos.pick('general');
        openSection('images')();
      },
    },
    appointment: {
      allowed: can('appointments', 'create'),
      run: () =>
        go(
          appCommandNavigation('newAppointment', {
            organizationSlug,
            referrer,
            // The booking is the person's (`who=` a contact id).
            search: file ? { who: file.patient.contactId } : {},
          }),
        ),
    },
    report: {
      // `POST …/reports` asks patient:update + patient:clinical_record:read (P14).
      allowed: can('patients', 'edit') && opens('reports'),
      run: () => void navigate(organizationReportCreate(organizationSlug, patientId)),
    },
    note: { allowed: can('patients', 'create'), run: openSection('notes') },
  };

  const items = PATIENT_ADD_ITEMS.filter((id) => actions[id].allowed).map((id) => ({
    id,
    ...PATIENT_ADD_ITEM_LOOK[id],
    run: actions[id].run,
  }));

  return {
    items,
    reschedule: (visit) =>
      void navigate({
        ...organizationAppointment(organizationSlug, visit.appointmentId),
        search: { mode: 'reschedule', ...(referrer ? { from: referrer } : {}) },
      }),
    primaryFor: (target) => {
      const id = SECTION_PRIMARY_ITEM[target];
      return items.find((item) => item.id === id) ?? null;
    },
  };
}
