import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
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
  /** {@link RxAllergies.saveTyped} or {@link RxAllergies.readAgain} runs: the save waits. */
  isBusy: boolean;
  /**
   * Saves what is still typed, and waits for what is on its way: the saved list, or null when it
   * could not be saved — said, and the text back in the box.
   */
  saveTyped: () => Promise<readonly string[] | null>;
  /**
   * Reads the list from the server before a save (PF24): a colleague may have written an allergy
   * since. The panel and the guard take it; without an answer, the list on screen stands.
   */
  readAgain: () => Promise<readonly string[] | null>;
}

/** The newer of the file's read and this panel's own last save or read, which the file's next read follows. */
function newerOf(read: PatientRecord, own: PatientRecord | null): PatientRecord {
  const isOwnNewer = own && Date.parse(own.updatedAt) > Date.parse(read.updatedAt);
  return isOwnNewer ? own : read;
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
  const [own, setOwn] = useState<PatientRecord | null>(null);
  const [wanted, setWanted] = useState<PatientAllergies | null>(null);
  const [draft, setDraft] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  /** What the running writes work towards, and the run itself. */
  const target = useRef<PatientAllergies | null>(null);
  const running = useRef<Promise<PatientRecord | null> | null>(null);

  const current = newerOf(patient, own);
  const saved = patientAllergiesOf(current);
  const shown = wanted ?? saved;

  const writeAll = async (from: PatientRecord): Promise<PatientRecord | null> => {
    let record = from;
    let next = target.current;
    try {
      while (next) {
        record = await update.mutateAsync({ record, allergies: next });
        setOwn(record);
        // Changed again meanwhile: that goes over this save
        next = target.current === next ? null : target.current;
      }
      return record;
    } catch (error) {
      const lost = newAllergies(
        allergyItemsOf(patientAllergiesOf(record)),
        target.current ? allergyItemsOf(target.current) : [],
      );
      setDraft((typed) => [...lost, typed].filter(Boolean).join(', '));
      if (isRecordChanged(error)) notify.error(t(ALLERGIES_KEYS.changed), FAILED_TOAST);
      else notifyWriteError(error, FAILED_TOAST);
      return null;
    }
  };

  const write = async (allergies: PatientAllergies): Promise<PatientRecord | null> => {
    target.current = allergies;
    setWanted(allergies);
    if (running.current) return running.current;
    running.current = writeAll(current);
    const record = await running.current;
    running.current = null;
    target.current = null;
    setWanted(null);
    return record;
  };

  const saveTyped: RxAllergies['saveTyped'] = async () => {
    const problem = problemOf(shown, draft);
    if (problem) {
      notify.warning(problem);
      return null;
    }
    setIsBusy(true);
    setDraft('');
    const record = await write(addAllergies(shown, draft).allergies);
    setIsBusy(false);
    return record?.allergies ?? null;
  };

  const readAgain: RxAllergies['readAgain'] = async () => {
    const answer: { read?: PatientAllergiesRead } = {};
    const reading = fetchPatientAllergies(patient.id).then((read) => {
      answer.read = read;
    });
    setIsBusy(true);
    await atMost(reading, READ_AT_MOST_MS);
    setIsBusy(false);
    const { read } = answer;
    if (!read) return current.allergies;
    if (read.updatedAt !== current.updatedAt) {
      // Only the allergies are read here; the rest of the file catches up by its own read
      setOwn((latest) => newerOf({ ...current, ...read }, latest));
      void queryClient.invalidateQueries({
        queryKey: patientFileQueryKeys.detail(organizationId, patient.id),
      });
    }
    return read.allergies;
  };

  return {
    allergies: current.allergies,
    entry: { allergies: shown, draft },
    onChange: (next) => {
      setDraft(next.draft);
      if (next.allergies !== shown) void write(next.allergies);
    },
    canMarkNone: current.hasNoKnownAllergies !== null,
    isUnsaved: wanted !== null || draft.trim() !== '',
    isBusy,
    saveTyped,
    readAgain,
  };
}
