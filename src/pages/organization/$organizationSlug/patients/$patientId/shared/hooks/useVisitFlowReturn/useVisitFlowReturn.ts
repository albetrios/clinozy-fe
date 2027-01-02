import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useCallback } from 'react';

import { organizationPatientSection } from '@/lib/routes/patient-file-builders.ts';
import {
  isSessionDue,
  stageAfterRecord,
  type VisitRecord,
  type VisitRecordKind,
} from '@/shared/api/app/visits-contracts.ts';
import { APP_SECTION_ROUTES } from '@/shared/app/app-home.ts';
import { VISIT_REFERRER } from '@/shared/app/app-referrer.ts';
import { useIsStillAt } from '@/shared/hooks/useIsStillAt/index.ts';
import { isReadRefused, useKeptRecord } from '@/shared/hooks/useKeptRecord/index.ts';
import { usePatientBoughtOfferings } from '@/shared/hooks/usePatientPackages/index.ts';
import { useTodayMoves } from '@/shared/hooks/useTodayFloor/index.ts';
import { usePatientTreatments } from '@/shared/hooks/useTreatments/index.ts';
import { useOpenVisit } from '@/shared/hooks/useVisits/index.ts';

import { usePatientFileContext } from '../../patient-file-context.ts';

/**
 * The params the visit flow keeps across the file: the flow open, the visit it is on, and Today
 * when it came from there.
 */
export interface VisitFlowSearch {
  visit: 'open';
  /** The visit's booking (bug 187) — left out when the link named none. */
  appointment?: string;
  from?: typeof VISIT_REFERRER;
}

/**
 * The search that keeps the visit flow open across a record drawer (the Rx,
 * the treatment) on the same visit — `appointment`, the visit's booking (bug
 * 187: with two visits open, the drawer writes at and closes back to the one
 * it was opened from) — and carries its way back: `from=today` when Today's
 * card opened it (KICKOFF §6.6; L-64).
 */
export function visitFlowSearch(from: unknown, appointmentId?: string): VisitFlowSearch {
  return {
    visit: 'open',
    ...(appointmentId ? { appointment: appointmentId } : {}),
    ...(from === VISIT_REFERRER ? { from } : {}),
  };
}

/** What the visit flow's links and the drawers it opens read of the URL. */
export interface VisitFlowReturn {
  /** The drawer was opened from the flow (`?visit=open`). */
  inFlow: boolean;
  /**
   * The visit the flow is on — the one the link names (`appointment`), else the patient's first
   * open visit; null outside the flow, or when it is not open (a named visit never falls back).
   */
  visit: VisitRecord | null;
  /** The open visit has been read (always, outside the flow). */
  ready: boolean;
  /** Today opened the flow (`from=today`): its exits go back there. */
  fromToday: boolean;
  /** Back to the flow on the Overview, keeping its way back. */
  backToFlow: () => void;
  /** Out of the flow: Today when it came from there, else the Overview. */
  leaveFlow: () => void;
  /**
   * Move the open visit on after a record written in it (Q8 — the plan's proposal, pending the
   * user: the client calls `…/stage` after the write): an Rx to Treatment while a session is
   * due, else to Checkout; a session to Checkout; never backwards, nothing outside the flow.
   */
  advanceAfter: (kind: VisitRecordKind) => void;
}

/**
 * The visit's stage move after a record (Q8): what decides whether a session is still due — the
 * sessions recorded at it and what the patient bought, packages and treatments paid ahead (the
 * server's counts) — read only in the
 * flow, and Today's own stage move.
 */
function useAdvanceAfter(patientId: string, visit: VisitRecord | null) {
  const { viewable } = usePatientFileContext();
  const reads = visit !== null;
  const purchases = usePatientBoughtOfferings(patientId, { enabled: reads });
  const treatments = usePatientTreatments(patientId, {
    enabled: reads && viewable.includes('treatments'),
    // Only a stage decision reads it; the flow's Treatment card shows its failure.
    notifyOnError: false,
  });
  const { moveStage } = useTodayMoves();
  const { mutate } = moveStage;
  return useCallback(
    (kind: VisitRecordKind) => {
      if (!visit) return;
      const sessionRecorded = (treatments.data ?? []).some(
        (row) => row.appointmentId === visit.appointmentId && row.status === 'done',
      );
      const sessionDue = isSessionDue({
        visit,
        sessionRecorded,
        packages: purchases.data ?? [],
      });
      const stage = stageAfterRecord(kind, { visit, sessionDue });
      if (stage) mutate({ appointmentId: visit.appointmentId, stage });
    },
    [visit, treatments.data, purchases.data, mutate],
  );
}

/**
 * The visit flow's place in the URL (KICKOFF §6.6; L-64): a record drawer opened from the flow
 * (`prescriptions/create?visit=open&appointment=…`) knows its visit — the booking a new record is
 * written at, the one the link names (bug 187) — moves it on once it has written one, and closes back to the flow; the flow's exits
 * (Pause, Complete visit) and the file's way back return to Today when Today's card opened it
 * (`from=today`).
 */
export function useVisitFlowReturn(): VisitFlowReturn {
  const search: { visit?: unknown; appointment?: unknown; from?: unknown } = useSearch({
    strict: false,
  });
  const { organizationSlug = '' } = useParams({ strict: false });
  const { patientId } = usePatientFileContext();
  const navigate = useNavigate();
  const isStillAt = useIsStillAt();
  const inFlow = search.visit === 'open';
  const fromToday = search.from === VISIT_REFERRER;
  const named =
    typeof search.appointment === 'string' && search.appointment !== ''
      ? search.appointment
      : undefined;
  const open = useOpenVisit(inFlow ? patientId : '', named);
  // Read again while a record is being written (a changed role), the visit it is written at stays.
  const visit =
    useKeptRecord(
      inFlow ? `${patientId}:${named ?? ''}` : undefined,
      open.data ?? undefined,
      open.data === null || isReadRefused(open.error),
    ) ?? null;
  const advanceAfter = useAdvanceAfter(patientId, visit);

  // Back on the visit the drawer wrote at — named by the link, else the one it read.
  const flowVisitId = named ?? visit?.appointmentId;
  const backToFlow = useCallback(() => {
    if (!isStillAt()) return;
    void navigate({
      ...organizationPatientSection(organizationSlug, patientId, 'timeline'),
      search: visitFlowSearch(fromToday ? VISIT_REFERRER : undefined, flowVisitId),
      replace: true,
    });
  }, [isStillAt, navigate, organizationSlug, patientId, fromToday, flowVisitId]);

  const leaveFlow = useCallback(() => {
    if (!isStillAt()) return;
    if (fromToday) {
      void navigate({ to: APP_SECTION_ROUTES.today, params: { organizationSlug } });
      return;
    }
    void navigate({
      ...organizationPatientSection(organizationSlug, patientId, 'timeline'),
      search: {},
      replace: true,
    });
  }, [isStillAt, navigate, organizationSlug, patientId, fromToday]);

  return {
    inFlow,
    visit,
    ready: visit !== null || !(inFlow && open.isPending),
    fromToday,
    backToFlow,
    leaveFlow,
    advanceAfter,
  };
}
