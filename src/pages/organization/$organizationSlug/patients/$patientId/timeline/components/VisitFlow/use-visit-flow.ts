import { type InfiniteData, useQueryClient } from '@tanstack/react-query';
import { useParams, useSearch } from '@tanstack/react-router';
import { useEffect, useEffectEvent, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { readNow } from '@/core/http/queryClient.ts';
import { isolateValues } from '@/lib/bidi-isolate.ts';
import {
  organizationPrescriptionCreate,
  organizationTreatmentCreate,
} from '@/lib/routes/patient-file-builders.ts';
import { appToday, localDateOf } from '@/shared/api/app/app-time.ts';
import { appointmentQueryKeys } from '@/shared/api/app/appointments-api.ts';
import { invoiceQueryKeys } from '@/shared/api/app/invoices-api.ts';
import type { InvoiceRecord } from '@/shared/api/app/invoices-contracts.ts';
import {
  type PatientPurchaseRow,
  purchaseToSpend,
} from '@/shared/api/app/patient-packages-contracts.ts';
import { patientName } from '@/shared/api/app/patients-contracts.ts';
import {
  type PrescriptionKit,
  type PrescriptionRecord,
  rxRepeatedItems,
} from '@/shared/api/app/prescriptions-contracts.ts';
import { moveFloorStage } from '@/shared/api/app/today-api.ts';
import { TODAY_REFETCH_MS } from '@/shared/api/app/today-contracts.ts';
import { sessionNumberOf } from '@/shared/api/app/treatment-sessions.ts';
import {
  listPatientTreatments,
  treatmentQueryKeys,
} from '@/shared/api/app/treatments-api.ts';
import type { TreatmentRecord } from '@/shared/api/app/treatments-contracts.ts';
import type { VisitConsultation } from '@/shared/api/app/visit-consultation.ts';
import { fetchVisit, visitQueryKeys } from '@/shared/api/app/visits-api.ts';
import {
  stageAfterPayment,
  type VisitCheck,
  type VisitChecks,
  visitChecksOf,
  type VisitRecord,
} from '@/shared/api/app/visits-contracts.ts';
import type { ListPage } from '@/shared/api/fetch-list-page.ts';
import { appCommandNavigation } from '@/shared/app/app-command-targets.ts';
import { CROSS_ROOM_PARAM, visitFlowReferrer } from '@/shared/app/app-referrer.ts';
import { passesPatientFileGate } from '@/shared/app/patient-file-sections.ts';
import { notifyError } from '@/shared/errors/errorHandler.ts';
import { apiErrorReason, isHttpError } from '@/shared/errors/HttpError.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useAppMutation } from '@/shared/hooks/useAppMutation/index.ts';
import { useAppNavigate } from '@/shared/hooks/useAppNavigate/index.ts';
import { useMoveAppointment } from '@/shared/hooks/useAppointments/index.ts';
import { useInvoiceList } from '@/shared/hooks/useInvoices/index.ts';
import { useIsUncovered } from '@/shared/hooks/useIsStillAt/index.ts';
import { useLocaleFormat } from '@/shared/hooks/useLocaleFormat/index.ts';
import { useCachedPatientFile } from '@/shared/hooks/usePatientFile/index.ts';
import { usePatientBoughtOfferings } from '@/shared/hooks/usePatientPackages/index.ts';
import { usePaymentAccess } from '@/shared/hooks/usePaymentAccess/index.ts';
import { useOpenInvoices } from '@/shared/hooks/usePayments/index.ts';
import {
  useCreatePrescription,
  useLoadRxFollowUp,
  usePatientPrescriptions,
  usePrescriptionAccess,
  usePrescriptionKits,
} from '@/shared/hooks/usePrescriptions/index.ts';
import { useSingleFlight } from '@/shared/hooks/useSingleFlight/index.ts';
import {
  useCreateNextTreatment,
  usePatientTreatments,
} from '@/shared/hooks/useTreatments/index.ts';
import { useVisitConsultation } from '@/shared/hooks/useVisitConsultation/index.ts';
import {
  useSetVisitCheck,
  useSetVisitPaused,
  useVisitChecks,
} from '@/shared/hooks/useVisits/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

import { useDefaultStaff } from '../../../shared/components/PatientStaffPicker/index.ts';
import { useRxAllergyCheck } from '../../../shared/hooks/useRxAllergyCheck/index.ts';
import {
  useVisitFlowReturn,
  type VisitFlowReturn,
  visitFlowSearch,
} from '../../../shared/hooks/useVisitFlowReturn/index.ts';
import { usePatientFileContext } from '../../../shared/patient-file-context.ts';
import type { RxAllergyMatch } from '../../../shared/rx-allergy.ts';
import { VISIT_FLOW_KEYS, VISIT_FLOW_NS } from './visit-flow.constants.ts';
import {
  isVisitBilled,
  itemsToBill,
  owingInvoices,
  repeatedSession,
  type VisitBill,
  visitBill,
} from './visit-flow.ts';

const K = VISIT_FLOW_KEYS;

/** A second tap within this many ms is the first one's, even when the save was faster. */
const DOUBLE_TAP_MS = 500;

/** One step's read: its state once read, whether it is loading or failed, and its Retry. */
export interface VisitFlowRead<T> {
  data: T | undefined;
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
}

/** What the flow reads of the visit: the checks, the records written at it, the last session. */
export interface VisitFlowRecords {
  /** The safety checks — undefined for a member who can't read the clinical record. */
  checks?: VisitFlowRead<VisitChecks>;
  /** The Rx written at the visit (the latest) — undefined without Prescriptions read. */
  prescription?: VisitFlowRead<PrescriptionRecord | null>;
  /** The session recorded at the visit — undefined without Treatments read. */
  treatment?: VisitFlowRead<TreatmentRecord | null>;
  /** The patient's last session before this visit — the "⚡ Repeat" and its settings. */
  lastTreatment: TreatmentRecord | null;
  /** The number a repeat of it takes off a package (`sessionNumberOf`; the save counts again). */
  nextSession: number;
  /**
   * The purchase the visit's session spent a session of — or, before it, the one a repeat would
   * show it spends: the last session's while it can, else the renewed one (`purchaseToSpend`;
   * the save asks the server again).
   */
  pack: PatientPurchaseRow | null;
  /** The member's Rx kits (`GET /app/prescription-kits`). */
  kits: readonly PrescriptionKit[];
  /**
   * What the visit has to bill and its invoice (D156) — undefined without `payment:read` or the
   * treatments' read (the visit's invoice is the one billing its sessions).
   */
  bill?: VisitFlowRead<VisitBill>;
}

/** What the flow may do — each action left out when the member can't. */
export interface VisitFlowActions {
  /**
   * Tick a check (`patient:update` with the clinical record), or untick it — that deletes its note,
   * so only with `patient:delete` (VC8, as bug 95).
   */
  toggleCheck?: (check: VisitCheck) => void;
  /** A check whose write is in flight — its tile waits. */
  checkSaving: (check: VisitCheck) => boolean;
  /** A ticked check the member may not untick — its tile stays ticked, not pressable. */
  checkLocked: (check: VisitCheck) => boolean;
  /**
   * One tap from a kit saves an Rx at the visit (the Rx gate; approved for an approver, Q19) — one
   * that matches an allergy, or cannot be checked, opens New prescription instead (bug 69).
   */
  prescribeKit?: (kit: PrescriptionKit) => void;
  writeRx?: () => void;
  /** "⚡ Repeat" — the last session again (the treatments gate). */
  repeatTreatment?: () => void;
  newTreatment?: () => void;
  /** Pause leaves the flow, the visit open; Resume runs it again (`appointment:update`). */
  pause?: () => void;
  resume?: () => void;
  complete?: () => void;
  /** "Create invoice from visit" — the Invoice drawer on its sessions (`payment:create`). */
  createInvoice?: () => void;
  /** "Custom invoice" — the Invoice drawer for this patient (`payment:create`). */
  customInvoice?: () => void;
  /** "Collect ₹X" — Receive payment against the visit's invoice that owes (`payment:create`). */
  collect?: () => void;
}

/** A list read narrowed to one of its rows. */
function readOf<Row, T>(
  query: {
    data: Row[] | undefined;
    isPending: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  },
  pick: (rows: readonly Row[]) => T,
): VisitFlowRead<T> {
  return {
    data: query.data ? pick(query.data) : undefined,
    isLoading: query.isPending && !query.isError,
    isError: query.isError && query.data === undefined,
    retry: () => void query.refetch(),
  };
}

/** What the member may read and write of the visit's records. */
function useFlowAccess() {
  const { viewable } = usePatientFileContext();
  const access = useAppAccess();
  const rx = usePrescriptionAccess();
  const money = usePaymentAccess();
  const resolved = access.isResolved;
  // The clinical record's code opens the Clinical notes section (its read).
  const readsClinical = viewable.includes('overview');
  const readsTreatments = viewable.includes('treatments');
  return {
    readsClinical,
    writesChecks: readsClinical && resolved && access.can('patients', 'edit'),
    // Unticking deletes the check's note (`DELETE …/clinical-notes/:id`, `patient:delete`).
    removesChecks: readsClinical && resolved && access.can('patients', 'delete'),
    readsRx: viewable.includes('prescriptions'),
    rx,
    readsTreatments,
    treats: resolved && passesPatientFileGate(access, 'treatments'),
    movesVisit: resolved && access.can('appointments', 'edit'),
    // The visit's invoice is found by the sessions it bills: both reads are needed.
    readsBill: readsTreatments && money.canRead,
    bills: money.canCreate,
  };
}

/** The flow's access to the visit's records. */
type FlowAccess = ReturnType<typeof useFlowAccess>;

/** One of the reads behind the visit's bill. */
interface BillSource {
  data: unknown;
  isError: boolean;
  refetch: () => unknown;
}

/** No consultation on the visit's bill. */
const NO_CONSULTATION: VisitConsultation = {
  state: 'none',
  offering: null,
  invoices: [],
};

/** The visit's bill as one read: everything it is worked out from, loading, failed and Retry together. */
function billRead(
  sources: readonly BillSource[],
  bill: () => VisitBill,
): VisitFlowRead<VisitBill> {
  const ready = sources.every((source) => source.data !== undefined);
  const failed =
    !ready && sources.some((source) => source.isError && source.data === undefined);
  return {
    data: ready ? bill() : undefined,
    isLoading: !(failed || ready),
    isError: failed,
    retry: () => {
      for (const source of sources) {
        Promise.resolve(source.refetch()).catch(() => undefined);
      }
    },
  };
}

/** The visit's bill, and the same bill worked out over the sessions a fresh read found. */
interface FlowBill {
  read: VisitFlowRead<VisitBill> | undefined;
  /** The bill over `sessions` (the visit's, read again) and the reads behind it as they stand. */
  billOf: (sessions: readonly TreatmentRecord[]) => VisitBill;
}

/**
 * The reads that follow another desk's writes (bug 159; VC13): asked again on each opening of
 * the flow and each minute while it is open — Today's own poll, so the board and the flow agree.
 * The rows on screen stay while they read.
 */
const FRESH_READS = {
  refetchInterval: TODAY_REFETCH_MS,
  refetchOnMount: 'always',
} as const;

/**
 * The visit's bill (D156): its sessions against the patient's invoices of its day — the visit's
 * own are among them — its consultation, and what the purchases its sessions spent still owe on
 * the invoices that sold them. Undefined for a member who may not read it.
 */
function useFlowBill(
  visit: VisitRecord,
  can: FlowAccess,
  {
    treatments,
    purchases,
    visitSessions,
  }: {
    treatments: ReturnType<typeof usePatientTreatments>;
    purchases: ReturnType<typeof usePatientBoughtOfferings>;
    /** The sessions done at the visit. */
    visitSessions: readonly TreatmentRecord[];
  },
): FlowBill {
  const { patientId } = usePatientFileContext();
  const invoices = useInvoiceList(
    { patientId, day: visit.booking.date },
    can.readsBill,
    FRESH_READS,
  );
  const consultation = useVisitConsultation(visit.booking, { enabled: can.readsBill });
  const spends = visitSessions.some((row) => row.packageId !== null);
  const openInvoices = useOpenInvoices(can.readsBill && spends ? patientId : null);
  const billOf = (sessions: readonly TreatmentRecord[]) =>
    visitBill({
      sessions,
      invoices: invoices.rows,
      consultation: consultation.data ?? NO_CONSULTATION,
      purchases: purchases.data ?? [],
      openInvoices: openInvoices.data ?? [],
    });
  if (!can.readsBill) return { read: undefined, billOf };
  const read = billRead(
    [
      treatments,
      // No answer yet, or a first read that failed, is not "no invoices"; a poll that fails
      // keeps the rows it had (an empty page included), so the bill does not blink.
      {
        ...invoices,
        data: invoices.firstPage === undefined ? undefined : invoices.rows,
      },
      consultation,
      ...(spends ? [openInvoices] : []),
      ...(spends || visitSessions.some((row) => row.isBilled === null)
        ? [purchases]
        : []),
    ],
    () => billOf(visitSessions),
  );
  return { read, billOf };
}

/** What every part of the flow's actions starts from: the visit, its records, the access, the URL. */
interface FlowBase {
  visit: VisitRecord;
  records: VisitFlowRecords;
  can: FlowAccess;
  flow: VisitFlowReturn;
  /** The visit's bill over sessions read again (see {@link FlowBill}). */
  billOf: FlowBill['billOf'];
  /** When the polled sessions last answered — each poll tick changes it. */
  pollStamp: number;
}

/**
 * The visit's records the flow reads (KICKOFF §6.6; api-integration §5.4): its safety-check
 * notes, the patient's prescriptions and sessions — the visit's own are the ones carrying its
 * booking — their packages and the member's kits. Each read only with its code.
 */
function useFlowRecords(
  visit: VisitRecord,
  can: FlowAccess,
): { records: VisitFlowRecords; billOf: FlowBill['billOf']; pollStamp: number } {
  const { patientId } = usePatientFileContext();
  const { appointmentId } = visit;
  const checks = useVisitChecks(
    { patientId, appointmentId },
    { enabled: can.readsClinical },
  );
  // The cards show these failures in place (their Retry).
  const prescriptions = usePatientPrescriptions(patientId, {
    enabled: can.readsRx,
    notifyOnError: false,
  });
  const treatments = usePatientTreatments(patientId, {
    enabled: can.readsTreatments,
    notifyOnError: false,
    ...FRESH_READS,
  });
  const purchases = usePatientBoughtOfferings(patientId, {
    enabled: can.readsTreatments,
  });
  const kits = usePrescriptionKits({ enabled: can.rx.writes });

  const atVisit = (row: { appointmentId: string | null }) =>
    row.appointmentId === appointmentId;
  const sessions = (treatments.data ?? []).filter((row) => row.status === 'done');
  const visitSessions = sessions.filter(atVisit);
  const visitSession = visitSessions[0] ?? null;
  const lastTreatment = sessions.find((row) => !atVisit(row)) ?? null;
  const owned = purchases.data ?? [];
  const { read: bill, billOf } = useFlowBill(visit, can, {
    treatments,
    purchases,
    visitSessions,
  });
  const pack = visitSession
    ? (owned.find((row) => row.id === visitSession.packageId) ?? null)
    : purchaseToSpend(owned, {
        offeringId: lastTreatment?.offeringId ?? null,
        purchaseId: lastTreatment?.packageId,
      });

  const records: VisitFlowRecords = {
    checks: can.readsClinical ? readOf(checks, visitChecksOf) : undefined,
    prescription: can.readsRx
      ? readOf(prescriptions, (rows) => rows.find(atVisit) ?? null)
      : undefined,
    treatment: can.readsTreatments ? readOf(treatments, () => visitSession) : undefined,
    lastTreatment,
    nextSession: lastTreatment ? sessionNumberOf(sessions, lastTreatment) : 1,
    pack,
    kits: kits.data ?? [],
    bill,
  };
  return { records, billOf, pollStamp: treatments.dataUpdatedAt };
}

/** "Visit completed · 1 package session used · follow-up set for 26 Oct", each part only when it happened. */
function useCompletedText(records: VisitFlowRecords): () => string {
  const { t } = useTranslation(VISIT_FLOW_NS);
  const { formatDate } = useLocaleFormat();
  return () => {
    const parts = [t(K.completed)];
    // Every billed session spends a purchase; only a package's is "a package session" (bug 163).
    if (records.treatment?.data?.packageId && records.pack?.isPackage === true) {
      parts.push(t(K.packageUsed));
    }
    const followUp = records.prescription?.data?.followUpDate;
    if (followUp) {
      const date = formatDate(
        localDateOf(followUp),
        { day: 'numeric', month: 'short' },
        { civilDay: true },
      );
      parts.push(t(K.followUp, { date }));
    }
    return parts.join(' · ');
  };
}

/**
 * The visit's own moves (`appointment:update`): Pause (`…/pause`, then out of the flow — the
 * visit stays open), Resume (`…/resume`) and "✓ Complete visit" (`…/complete` — the visit leaves
 * the Overview, which drops its `visit=open`).
 */
function useVisitMoves({
  visit,
  records,
  can,
  flow,
}: FlowBase): Pick<VisitFlowActions, 'pause' | 'resume' | 'complete'> {
  const setPaused = useSetVisitPaused();
  const completedText = useCompletedText(records);
  const complete = useMoveAppointment({ announce: completedText });
  if (!can.movesVisit) return {};
  const { appointmentId } = visit;
  const paused = visit.pausedAt !== null;
  return {
    pause: paused
      ? undefined
      : () =>
          setPaused.mutate(
            { appointmentId, paused: true },
            { onSuccess: flow.leaveFlow },
          ),
    resume: paused ? () => setPaused.mutate({ appointmentId, paused: false }) : undefined,
    complete: () =>
      complete.mutate({
        appointment: { ...visit.booking, doctor: null },
        route: 'complete',
      }),
  };
}

/** A refusal the same request would meet again: a 4xx but a timeout (408) or a rate limit (429). */
function isRefusal(error: unknown): boolean {
  return (
    isHttpError(error) &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408 &&
    error.status !== 429
  );
}

/** One write per tap: the key stays taken for {@link DOUBLE_TAP_MS}; a failed one frees it at once. */
function useOncePerTap() {
  const once = useSingleFlight();
  return (key: string, action: () => Promise<unknown>) =>
    void once(key, async () => {
      const tapOver = new Promise((resolve) => setTimeout(resolve, DOUBLE_TAP_MS));
      await action();
      await tapOver;
    });
}

/**
 * Prescription and Treatment: a kit's Rx in one tap and "Write prescription" (the Rx gate), "⚡
 * Repeat" and "New treatment" (the treatments gate) — the treatment waiting for the checks
 * ("Finish check-in first"). Each record written here moves the visit on (Q8).
 */
function useRecordActions({
  visit,
  records,
  can,
  flow,
}: FlowBase): Pick<
  VisitFlowActions,
  'prescribeKit' | 'writeRx' | 'repeatTreatment' | 'newTreatment'
> {
  const { t } = useTranslation(VISIT_FLOW_NS);
  const navigate = useAppNavigate();
  const { organizationSlug = '' } = useParams({ strict: false });
  const { patientId, file } = usePatientFileContext();
  const createRx = useCreatePrescription();
  const loadFollowUp = useLoadRxFollowUp();
  const cachedFile = useCachedPatientFile();
  const createNext = useCreateNextTreatment();
  const once = useOncePerTap();
  const checkAllergies = useRxAllergyCheck();
  const isUncovered = useIsUncovered();
  const doctor = useDefaultStaff('doctor', visit.booking.doctorId);
  const { appointmentId } = visit;
  // The drawers keep the flow open behind them and close back to it.
  const inFlow = visitFlowSearch(
    flow.fromToday ? 'today' : undefined,
    visit.appointmentId,
  );
  // Unreadable checks gate nothing; checks still loading are not done yet.
  const checks = records.checks?.data;
  const checked =
    records.checks === undefined ||
    (checks !== undefined && Object.values(checks).every(Boolean));
  const whenChecked = (run: () => void) => () => {
    if (checked) run();
    else notify.info(t(K.treatment.blocked));
  };
  const toNewTreatment = () =>
    void navigate({
      ...organizationTreatmentCreate(organizationSlug, patientId),
      search: inFlow,
    });
  const { lastTreatment } = records;
  const doctorId = doctor.id;

  /** The kit in New prescription at the visit, where its warning is answered — and why. */
  const openWithKit = async (kit: PrescriptionKit, match: RxAllergyMatch | null) => {
    notify.warning(
      match
        ? t(
            K.rx.allergy,
            isolateValues({
              name: kit.name,
              medicine: match.medicineName,
              allergies: match.allergies.join(', '),
            }),
          )
        : t(K.rx.unchecked, isolateValues({ name: kit.name })),
      // Read over another page, "the patient" would be the one open there.
      ...(isUncovered() || !file ? [] : [{ description: patientName(file.patient) }]),
    );
    if (!isUncovered()) return;
    await navigate({
      ...organizationPrescriptionCreate(organizationSlug, patientId),
      search: { ...inFlow, kit: kit.id },
    });
  };
  /**
   * The kit's Rx, with the follow-up New prescription and Copy would give it (bug 190): the first
   * visit booked after today, the bookings asked of the server now, else the file's follow-up date
   * (a read that fails or is still out after `RX_FOLLOW_UP_WAIT_MS` falls back to it). The file is
   * the one the allergy check has just read from the server, else the one on screen.
   */
  const saveKit = async (doctorId: string, kit: PrescriptionKit) => {
    const today = appToday();
    const now = cachedFile(patientId) ?? file;
    const followUpDate = await loadFollowUp({ after: today, file: now });
    return createRx.mutateAsync(
      {
        patientId,
        appointmentId,
        approve: can.rx.approves,
        fields: {
          doctorId,
          date: today,
          items: rxRepeatedItems(kit.items),
          advice: null,
          labReport: null,
          procedureToday: null,
          followUpDate,
        },
      },
      {
        onSuccess: () => {
          flow.advanceAfter('prescription');
          notify.success(t(K.rx.prescribed, { name: kit.name }));
        },
      },
    );
  };
  const prescribe = (doctorId: string, kit: PrescriptionKit) =>
    once('prescription', async () => {
      const check = await checkAllergies(kit.items);
      if (check.state === 'clear') await saveKit(doctorId, kit);
      else await openWithKit(kit, check.state === 'matches' ? check.match : null);
    });

  const repeat = (last: TreatmentRecord) =>
    once('treatment', () =>
      createNext.mutateAsync(
        { patientId, after: last, input: repeatedSession(last, appointmentId) },
        {
          onSuccess: (saved) => {
            flow.advanceAfter('treatment');
            notify.success(t(K.treatment.repeated, { session: saved.sessionNumber }));
          },
        },
      ),
    );

  return {
    prescribeKit:
      can.rx.writes && doctorId ? (kit) => prescribe(doctorId, kit) : undefined,
    writeRx: can.rx.writes
      ? () =>
          void navigate({
            ...organizationPrescriptionCreate(organizationSlug, patientId),
            search: inFlow,
          })
      : undefined,
    // Once the visit has its session, a second one is a new treatment, not the last again.
    repeatTreatment:
      can.treats && lastTreatment && !records.treatment?.data
        ? whenChecked(() => repeat(lastTreatment))
        : undefined,
    newTreatment: can.treats ? whenChecked(toNewTreatment) : undefined,
  };
}

/**
 * Invoice and Collect (D156; `payment:create`): "Create invoice from visit" opens the Invoice
 * drawer on the visit's sessions still to bill and its consultation's fee (`?appointment=`), on a
 * blank bill for a name off the price list — "Nothing to bill" when it has none — and "Custom invoice" on the patient alone, while something of the visit is still to bill;
 * "Collect ₹X" opens Receive payment against the oldest of the visit's invoices that owes. Each
 * drawer opens over the flow and closes back into it.
 */
function useMoneyActions({
  visit,
  records,
  can,
  flow,
  billOf,
}: FlowBase): Pick<VisitFlowActions, 'createInvoice' | 'customInvoice' | 'collect'> {
  const { t } = useTranslation(VISIT_FLOW_NS);
  const navigate = useAppNavigate();
  const { organizationSlug = '' } = useParams({ strict: false });
  const { patientId } = usePatientFileContext();
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const once = useOncePerTap();
  const bill = records.bill?.data;
  if (!(can.readsBill && can.bills && bill)) return {};
  const referrer = visitFlowReferrer(patientId, flow.fromToday, visit.appointmentId);
  const newInvoice = (search: Record<string, string>) =>
    void navigate(
      appCommandNavigation('newInvoice', {
        organizationSlug,
        referrer,
        search: { type: 'clinic', patient: patientId, ...search },
      }),
    );
  const [owing] = owingInvoices(bill);
  const collect = owing
    ? () =>
        void navigate(
          appCommandNavigation('newReceipt', {
            organizationSlug,
            referrer,
            search: { patient: patientId, invoice: owing.id },
          }),
        )
    : undefined;
  if (bill.invoices.length > 0 && isVisitBilled(bill)) return { collect };

  /**
   * "Create invoice from visit" on the sessions as the server has them now (bug 159): another
   * computer may have recorded one, or billed it, since the last read — a session still to bill
   * opens the drawer; one billed on no invoice the list has yet reads the invoices again — when
   * they now hold its bill the flow shows it and offers no second one (a package that covered it
   * has none, and goes on); "Nothing to bill" only when there is truly nothing.
   */
  const billVisit = async () => {
    const { appointmentId: appointment } = visit;
    const queryKey = treatmentQueryKeys.patient(organizationId, patientId);
    let sessions: TreatmentRecord[];
    try {
      const rows = await readNow(queryClient, {
        queryKey,
        queryFn: () => listPatientTreatments(patientId),
        staleTime: 0,
      });
      sessions = rows.filter(
        (row) => row.status === 'done' && row.appointmentId === appointment,
      );
    } catch (error) {
      notifyError(error);
      return;
    }
    const now = billOf(sessions);
    if (now.toBill.length > 0) {
      newInvoice({ appointment });
      return;
    }
    const unseen = sessions.filter(
      (row) => row.isBilled === true && !onABill(now.invoices, row.id),
    );
    if (unseen.length > 0) {
      // The invoices' poll may lag the sessions': read them before saying anything.
      const invoiceKey = invoiceQueryKeys.list(organizationId, {
        patientId,
        day: visit.booking.date,
      });
      await queryClient.refetchQueries({ queryKey: invoiceKey, exact: true });
      const fresh =
        queryClient
          .getQueryData<InfiniteData<ListPage<InvoiceRecord>>>(invoiceKey)
          ?.pages.flatMap((page) => page.rows) ?? [];
      if (unseen.some((row) => onABill(fresh, row.id))) return;
    }
    if (itemsToBill(now) > 0 || now.consultation.state === 'pick') {
      newInvoice({ appointment, type: 'consultation' });
    }
    // A name off the price list: the desk adds it on a bill of its own making.
    else if (now.unlisted.length > 0) newInvoice({});
    else notify.info(t(K.invoice.nothing));
  };
  return {
    collect,
    // A double tap opens one drawer.
    createInvoice: () => once('invoice', billVisit),
    customInvoice: () => newInvoice({}),
  };
}

/**
 * A paid visit moves on (bug 189; D102, VC10, VC11): whenever the flow sees the visit at
 * Checkout with its own invoices paid in full — right after a payment, on a reload, after a
 * closed drawer or a payment taken at another desk — it reads the visit again by its id
 * (`GET /app/appointments/:id`, whose `has_prescription_to_fill` the server answers for any member
 * who reads bookings, VC20), then sends it to the Pharmacy lane (`…/stage`) while an approved Rx
 * is still to dispense, or completes it through the one path "Complete visit" takes (its
 * follow-up included). Older dues don't block; a visit paid for by a package alone has no receipt
 * and stays for the desk (VC21). An answer without the flag moves nothing — never a guess. One
 * move per visit while it is out; a `409 transition_not_allowed` means someone moved it first —
 * done, and the visit is read again. Nothing for a member who may not move the visit.
 */
function usePaidVisitMove({ visit, records, can, pollStamp }: FlowBase): void {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const { t } = useTranslation(VISIT_FLOW_NS);
  const completedText = useCompletedText(records);
  // The flow's own words on a failure below; a 409 is not one.
  const complete = useMoveAppointment({ announce: completedText, notifyOnError: false });
  const moveStage = useAppMutation({
    mutationFn: (
      { appointmentId, stage }: { appointmentId: string; stage: 'pharmacy' },
      action,
    ) => moveFloorStage({ appointmentId, stage, ...action }),
    invalidateKeys: [appointmentQueryKeys.all],
    notifyOnError: false,
    onSuccess: () => {
      notify.success(t(VISIT_FLOW_KEYS.sentToPharmacy));
    },
  });
  /** The visit whose move is out or done — a second sight of the paid bill moves nothing. */
  const moved = useRef<string | null>(null);
  /** A move is out — never a second beside it. */
  const moving = useRef(false);
  /** The visit whose failure was said already — a retry on each poll says it once. */
  const warned = useRef<string | null>(null);
  const bill = records.bill?.data;
  const paid =
    bill !== undefined &&
    bill.invoices.length > 0 &&
    isVisitBilled(bill) &&
    bill.invoices.every((invoice) => invoice.due <= 0);
  // A drawer open over the flow (an invoice, a payment) holds the move: a half-typed bill keeps
  // its visit. Closing it is another sight of the paid bill. (The Rx and treatment drawers are
  // other sections' routes — the flow is not mounted under them.)
  const search: Record<string, unknown> = useSearch({ strict: false });
  const drawerOpen = search[CROSS_ROOM_PARAM] !== undefined;
  const due =
    can.movesVisit && !drawerOpen && visit.stage === 'checkout' && paid && bill
      ? bill.invoices.reduce((sum, invoice) => sum + invoice.due, 0)
      : null;

  /** Whether a drawer opened over the flow while the visit was read — read when asked. */
  const holds = useEffectEvent(() => drawerOpen);
  const moveOn = useEffectEvent(async (billDue: number) => {
    const { appointmentId } = visit;
    const { contactId } = visit.booking;
    if (moved.current === appointmentId || moving.current) return;
    moving.current = true;
    try {
      // The visit as it is now, with what is still to dispense — the flow's copy may be a list
      // row (no flag) or older than a move made at another desk.
      const now = await readNow(queryClient, {
        queryKey: [
          ...visitQueryKeys.one(organizationId, contactId, appointmentId),
          'now',
        ],
        queryFn: () => fetchVisit({ appointmentId, contactId }),
        staleTime: 0,
      });
      if (now === null) {
        // Closed meanwhile: nothing to move.
        moved.current = appointmentId;
        void queryClient.invalidateQueries({ queryKey: visitQueryKeys.all });
        return;
      }
      // The server did not say: no guess — asked again on the next poll. A drawer opened
      // meanwhile holds it too.
      if (now.prescriptionToFill === undefined || holds()) return;
      const next = stageAfterPayment({
        stage: now.stage,
        billDue,
        rxToFill: now.prescriptionToFill,
      });
      if (next === 'pharmacy') {
        await moveStage.mutateAsync({ appointmentId, stage: 'pharmacy' });
      } else if (next === 'complete') {
        await complete.mutateAsync({
          appointment: { ...visit.booking, doctor: null },
          route: 'complete',
        });
      }
      // Moved, or no longer at Checkout: done either way.
      moved.current = appointmentId;
    } catch (error) {
      if (apiErrorReason(error) === 'transition_not_allowed') {
        // Moved at another desk already: what it is now is the visit's to say.
        moved.current = appointmentId;
        void queryClient.invalidateQueries({ queryKey: appointmentQueryKeys.all });
        return;
      }
      if (isRefusal(error)) {
        // The server refused it (a role, a rule): asking again would be refused again.
        moved.current = appointmentId;
        if (warned.current !== appointmentId) notifyError(error);
        warned.current = appointmentId;
        return;
      }
      // Not moved: the next poll tries again; the failure is said once.
      if (warned.current !== appointmentId) notifyError(error);
      warned.current = appointmentId;
    } finally {
      moving.current = false;
    }
  });

  // Each poll's answer (the sessions' read time) is another sight of the paid bill.
  useEffect(() => {
    if (due !== null) void moveOn(due);
  }, [due, visit.appointmentId, pollStamp]);
}

/** Tick or untick a safety check — one note per check at the visit. */
function useCheckActions({
  visit,
  records,
  can,
}: FlowBase): Pick<VisitFlowActions, 'toggleCheck' | 'checkSaving' | 'checkLocked'> {
  const { patientId } = usePatientFileContext();
  const setCheck = useSetVisitCheck({ patientId, appointmentId: visit.appointmentId });
  const checks = records.checks?.data;
  // A tick's note has no id until the server answers.
  const checkSaving = (check: VisitCheck) => checks?.[check]?.id === '';
  // A server that refuses the untick would only spring the tick back (403).
  const checkLocked = (check: VisitCheck) =>
    !can.removesChecks && (checks?.[check] ?? null) !== null;
  return {
    checkSaving,
    checkLocked,
    toggleCheck:
      can.writesChecks && checks
        ? (check) => {
            if (checkSaving(check) || checkLocked(check)) return;
            setCheck.mutate({ check, noteId: checks[check]?.id ?? null });
          }
        : undefined,
  };
}

/** Whether one of these invoices bills the treatment session `id`. */
const onABill = (invoices: readonly InvoiceRecord[], id: string): boolean =>
  invoices.some((invoice) =>
    invoice.items.some((line) => line.treatmentIds.includes(id)),
  );

/**
 * The visit flow (KICKOFF §6.6 Visit flow; H:4871–4898) on clinozy-be: the visit's records — its
 * safety checks, the Rx and the session written at it, its invoice — and what the member may do
 * with them, each toasting in the flow's words.
 */
export function useVisitFlow(visit: VisitRecord): {
  records: VisitFlowRecords;
  actions: VisitFlowActions;
} {
  const can = useFlowAccess();
  const { records, billOf, pollStamp } = useFlowRecords(visit, can);
  const flow = useVisitFlowReturn();
  const base = { visit, records, can, flow, billOf, pollStamp };
  usePaidVisitMove(base);
  return {
    records,
    actions: {
      ...useCheckActions(base),
      ...useRecordActions(base),
      ...useVisitMoves(base),
      ...useMoneyActions(base),
    },
  };
}
