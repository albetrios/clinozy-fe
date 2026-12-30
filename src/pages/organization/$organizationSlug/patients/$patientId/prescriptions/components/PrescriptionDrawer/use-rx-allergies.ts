import { useQueryClient } from '@tanstack/react-query';
import { type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  addAllergies,
  allergyItemsOf,
  newAllergies,
  type PatientAllergies,
  patientAllergiesOf,
} from '@/shared/api/app/patient-allergies.ts';
import { patientFileQueryKeys } from '@/shared/api/app/patient-file-api.ts';
import {
  fetchPatientAllergies,
  type PatientAllergiesRead,
} from '@/shared/api/app/patients-api.ts';
import type { PatientRecord } from '@/shared/api/app/patients-contracts.ts';
import {
  ALLERGIES_KEYS,
  ALLERGIES_NS,
  type AllergiesEntry,
  useAllergyProblem,
} from '@/shared/components/AllergiesInput/index.ts';
import { notifyWriteError } from '@/shared/errors/errorHandler.ts';
import { isRecordChanged } from '@/shared/errors/HttpError.ts';
import { useUpdatePatientAllergies } from '@/shared/hooks/usePatients/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';
import { atMost } from '@/shared/tenancy/unsent-work.ts';

/** One failure toast: a second failed write replaces the first. */
const FAILED_TOAST = { id: 'rx-allergies-failed' };

/** The longest a save waits for {@link RxAllergies.readAgain}: the check never blocks it. */
const READ_AT_MOST_MS = 3000;

/** The patient's allergies as the Rx check panel reads and writes them. */
export interface RxAllergies {
  /** The saved list the guard reads; null when the member may not see it. */
  allergies: readonly string[] | null;
  /** What the panel shows: the saved allergies, or those on their way, and the typed text. */
  entry: AllergiesEntry;
  onChange: (entry: AllergiesEntry) => void;
  /** The file's read carried the "no known allergies" mark. */
  canMarkNone: boolean;
  /** Something typed or on its way that the file does not hold yet. */
  isUnsaved: boolean;
  /** The same as they stand this moment, for a save that has waited: a render may be behind. */
  now: () => {
    allergies: readonly string[] | null;
    isUnsaved: boolean;
    /** A write is under way: its allergies may land after a save that does not wait. */
    isWriting: boolean;
    /** Text stands in the box. */
    hasDraft: boolean;
    draft: string;
    /** An input method is still composing it: it is no word yet. */
    isComposing: boolean;
  };
  /** The text box, for a save that sends the person back to it. */
  boxRef: RefObject<HTMLInputElement | null>;
  /**
   * Saves what is still typed, and waits for what is on its way. False when it could not be saved
   * — said, and the text back in the box.
   */
  saveTyped: () => Promise<boolean>;
  /**
   * Waits for what is on its way, and writes nothing more. False when that was refused — said, and
   * its text back in the box.
   */
  settle: () => Promise<boolean>;
  /**
   * Reads the list from the server before a save (PF24): a colleague may have written an allergy
   * since. The panel and the guard take it; without an answer, the list on screen stands.
   */
  readAgain: () => Promise<void>;
}

/** What the panel holds over the file's read. */
interface PanelState {
  /** The panel's own last save or read of the patient. */
  own: PatientRecord | null;
  /** The allergies its running writes work towards; null when none runs. */
  wanted: PatientAllergies | null;
  draft: string;
  isComposing: boolean;
}

const START: PanelState = { own: null, wanted: null, draft: '', isComposing: false };

/**
 * The newer of the file's read and the panel's own last save or read of the same patient. A list the
 * member may no longer see (a changed role) is gone, whatever the panel still held.
 */
function newerOf(read: PatientRecord, own: PatientRecord | null): PatientRecord {
  const isOwnNewer =
    own?.id === read.id &&
    read.allergies !== null &&
    Date.parse(own.updatedAt) > Date.parse(read.updatedAt);
  return isOwnNewer ? own : read;
}

const holdsText = ({ draft }: PanelState) => draft.trim() !== '';

const isUnsaved = (state: PanelState) => state.wanted !== null || holdsText(state);

/**
 * The panel's state, and the same this moment (`live`): what a save finds after a wait, when the
 * last change may not have been rendered yet.
 */
function usePanelState(patient: PatientRecord) {
  const [state, setState] = useState(START);
  const live = useRef(START);
  const read = useRef(patient);
  useLayoutEffect(() => {
    read.current = patient;
  });
  return {
    state,
    live: () => live.current,
    current: () => newerOf(read.current, live.current.own),
    set: (patch: Partial<PanelState>) => {
      live.current = { ...live.current, ...patch };
      setState(live.current);
    },
  };
}

/**
 * The allergies in the prescription drawer (bug 69): each change is saved on the patient at once,
 * one write after another, each over the last one's answer. The guard reads the saved list alone,
 * so a warning never comes or goes before the server holds it. A write that failed says so, puts
 * the list back as it is saved — a colleague's, after a `409 record_changed` — and gives the
 * typed allergies back to the box.
 */
export function useRxAllergies(patient: PatientRecord): RxAllergies {
  const { t } = useTranslation(ALLERGIES_NS);
  const problemOf = useAllergyProblem();
  const update = useUpdatePatientAllergies({ notifyOnError: false });
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const { state, live, current, set } = usePanelState(patient);
  /** The run of writes under way: whether everything wanted was saved. */
  const running = useRef<Promise<boolean> | null>(null);
  const boxRef = useRef<HTMLInputElement>(null);

  const shown = newerOf(patient, state.own);
  const saved = patientAllergiesOf(shown);
  const allergies = saved.state === 'hidden' ? saved : (state.wanted ?? saved);

  const writeAll = async (): Promise<boolean> => {
    let record = current();
    let next = live().wanted;
    try {
      while (next) {
        record = await update.mutateAsync({ record, allergies: next });
        set({ own: record });
        // Changed again meanwhile: that goes over this save
        const { wanted } = live();
        next = wanted === next ? null : wanted;
      }
      set({ wanted: null });
      return true;
    } catch (error) {
      const { wanted, draft } = live();
      const lost = newAllergies(
        allergyItemsOf(patientAllergiesOf(record)),
        wanted ? allergyItemsOf(wanted) : [],
      );
      set({ wanted: null, draft: [...lost, draft].filter(Boolean).join(', ') });
      if (isRecordChanged(error)) notify.error(t(ALLERGIES_KEYS.changed), FAILED_TOAST);
      else notifyWriteError(error, FAILED_TOAST);
      return false;
    }
  };

  const write = async (wanted: PatientAllergies): Promise<boolean> => {
    set({ wanted });
    running.current ??= writeAll();
    const isSaved = await running.current;
    running.current = null;
    return isSaved;
  };

  const saveTyped: RxAllergies['saveTyped'] = async () => {
    const { wanted, draft } = live();
    const over = wanted ?? patientAllergiesOf(current());
    const problem = problemOf(over, draft);
    if (problem) {
      notify.warning(problem);
      return false;
    }
    set({ draft: '' });
    return write(addAllergies(over, draft).allergies);
  };

  const readAgain: RxAllergies['readAgain'] = async () => {
    const answer: { read?: PatientAllergiesRead } = {};
    const reading = fetchPatientAllergies(patient.id).then((read) => {
      answer.read = read;
    });
    await atMost(reading, READ_AT_MOST_MS);
    const { read } = answer;
    if (!read || read.updatedAt === current().updatedAt) return;
    // Only the allergies are read here; the rest of the file catches up by its own read
    set({ own: newerOf({ ...current(), ...read }, live().own) });
    void queryClient.invalidateQueries({
      queryKey: patientFileQueryKeys.detail(organizationId, patient.id),
    });
  };

  return {
    allergies: shown.allergies,
    entry: { allergies, draft: state.draft },
    onChange: (next) => {
      set({ draft: next.draft, isComposing: next.isComposing ?? false });
      if (next.allergies !== allergies) void write(next.allergies);
    },
    canMarkNone: shown.hasNoKnownAllergies !== null,
    isUnsaved: isUnsaved(state),
    now: () => ({
      allergies: current().allergies,
      isUnsaved: isUnsaved(live()),
      isWriting: live().wanted !== null,
      hasDraft: holdsText(live()),
      draft: live().draft.trim(),
      // An input method may never say it ended: without the focus, or its box, it has
      isComposing:
        live().isComposing &&
        boxRef.current !== null &&
        document.activeElement === boxRef.current,
    }),
    boxRef,
    saveTyped,
    settle: async () => (await running.current) ?? true,
    readAgain,
  };
}
