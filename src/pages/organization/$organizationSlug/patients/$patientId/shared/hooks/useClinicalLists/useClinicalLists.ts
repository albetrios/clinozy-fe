import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import { clinicalNoteQueryKeys } from '@/shared/api/app/clinical-notes-api.ts';
import type { PatientRecord } from '@/shared/api/app/patients-contracts.ts';
import type { LoadFailure } from '@/shared/errors/load-failure.ts';
import {
  useClinicalNotes,
  useCreateClinicalNote,
  useRemoveClinicalNote,
  useRestoreClinicalNote,
} from '@/shared/hooks/useClinicalNotes/index.ts';
import { giveBackDraft } from '@/shared/hooks/useKeptDraft/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';
import { guardUnsentWork } from '@/shared/tenancy/guard-unsent-work.ts';

import {
  type ClinicalChip,
  type ClinicalField,
  clinicalKindOf,
  clinicalNotesByField,
} from '../../patient-clinical.ts';
import { usePatientFileContext } from '../../patient-file-context.ts';
import { useSectionFailure } from '../useSectionFailure/index.ts';

/** What the chip cards read and write. */
export interface ClinicalLists {
  /**
   * Whether the member may read the clinical record (`patient:clinical_record:read`, the
   * Clinical notes section's code) — nothing clinical shows, nor is asked for, otherwise.
   */
  readable: boolean;
  /** The notes are not read yet — the file is loading, or their read is in flight. */
  isLoading: boolean;
  /** The notes could not be read and there are none to show: the reason, in the cards' place. */
  failure: LoadFailure | null;
  /** A list's chips: its notes, then the ones still saving; a chip being removed is gone already. */
  items: (field: ClinicalField) => readonly ClinicalChip[];
  /**
   * Add a chip — one note, shown at once as saving (never as saved); a refused write takes it
   * away again (its error toasts) and its words go back into the card's box
   * ({@link clinicalDraftKey}). The same chip still saving (any case) is not sent twice.
   */
  add: (field: ClinicalField, text: string) => void;
  /**
   * Add several chips — the Overview's smart note: one note each, shown at once as saving; a chip
   * its list already holds, or one still saving (any case), left as it is, so a second call
   * before the lists re-render sends nothing twice. Resolves, once all have an answer, with the
   * entries refused — whose words the caller gives back itself (its typed `source`, bug 102).
   */
  addAll: <Entry extends ClinicalEntry>(entries: readonly Entry[]) => Promise<Entry[]>;
  /**
   * Remove a chip at once — its note deleted with the reason `not_needed` (Q24); `true` once it
   * is, `false` when refused (the chip comes back, the error toasts) or still saving.
   */
  remove: (chip: ClinicalChip) => Promise<boolean>;
  /** Bring a removed chip back — the Undo of its "removed" toast (`…/restore`). */
  restore: (chip: ClinicalChip) => void;
}

/** One chip to add: its list, its words, and (the smart note's) the typed part it came from. */
export interface ClinicalEntry {
  field: ClinicalField;
  text: string;
  source?: string;
}

/** Between the chips a card's box holds once refused ones came back: Enter adds each on its own. */
export const CHIP_SEPARATOR = '; ';

/** Where a chip card's half-typed text is kept (`useKeptDraft`). */
export const clinicalDraftKey = (patientId: string, field: ClinicalField) =>
  `clinical:${patientId}:${field}`;

/** Where a patient's half-typed smart note is kept (`useKeptDraft`). */
export const smartNoteDraftKey = (patientId: string) => `smart-note:${patientId}`;

/** A chip whose note is still being written. */
interface SavingChip {
  patientId: string;
  field: ClinicalField;
  text: string;
  /** Its key until the note has an id. */
  key: string;
}

/** Whether two chips read the same, any case. */
const sameText = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** What marks a chip as being sent: its list and its words, any case. */
const sendingKey = (patient: string, field: ClinicalField, text: string) =>
  `${patient}:${field}:${text.toLowerCase()}`;

/** `set` without `id`. */
function without(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(set);
  next.delete(id);
  return next;
}

/** The chips still saving, once the one under `key` has landed or failed. */
const withoutSaving = (key: string) => (current: readonly SavingChip[]) =>
  current.filter((chip) => chip.key !== key);

/** The notes added in this file's session, with one more ("1 new"). */
const withAdded = (id: string) => (current: ReadonlySet<string>) =>
  new Set(current).add(id);

/**
 * The clinical chip cards' state on the patient's clinical notes (KICKOFF §6.6 Clinical notes;
 * `GET` / `POST` / `DELETE …/clinical-notes`, api-integration §5.4): one note per chip, never
 * edited. An add shows its chip before its `POST` lands and drops it if refused; a remove hides
 * the chip before its delete lands and puts it back if refused. "Added since the last visit"
 * has no marker on a note, so the chips added here, in this visit to the file, stand in for it.
 * Reads only for a member who may read the clinical record.
 */
export function useClinicalLists(
  patient: Pick<PatientRecord, 'id'> | undefined,
): ClinicalLists {
  const { viewable } = usePatientFileContext();
  const readable = viewable.includes('overview');
  const patientId = patient?.id;
  const notes = useClinicalNotes(patientId, { enabled: readable });
  const failure = useSectionFailure(notes, {
    hasRows: (notes.data?.length ?? 0) > 0,
    listId: `patient-clinical-notes:${patientId ?? ''}`,
  });
  const create = useCreateClinicalNote();
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const removeNote = useRemoveClinicalNote();
  const restoreNote = useRestoreClinicalNote();
  const [saving, setSaving] = useState<readonly SavingChip[]>([]);
  const [removing, setRemoving] = useState<ReadonlySet<string>>(new Set());
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  // The chips being sent right now — read before the lists re-render, so a double click, Enter
  // and a click, or Add pressed again on a slow line sends each one once (bug 102).
  const sending = useRef(new Set<string>());
  const byField = clinicalNotesByField(notes.data ?? []);

  const items = (field: ClinicalField): ClinicalChip[] => [
    ...byField[field]
      .filter((note) => !removing.has(note.id))
      .map((note) => ({
        id: note.id,
        text: note.text,
        pending: false,
        fresh: added.has(note.id),
      })),
    ...saving
      .filter((chip) => chip.patientId === patientId && chip.field === field)
      .map((chip) => ({ id: chip.key, text: chip.text, pending: true, fresh: true })),
  ];

  /** Whether a chip is already in its list or being sent (any case). */
  const held = (field: ClinicalField, text: string) =>
    sending.current.has(sendingKey(patientId ?? '', field, text)) ||
    items(field).some((chip) => sameText(chip.text, text));

  /**
   * Write one chip's note, showing the chip until it lands; closing the tab asks first meanwhile.
   * Resolves `false` when refused, once its chip is gone again. Its words go back into the box
   * under `giveBack` when one is named — even when its card is gone.
   */
  const save = async (
    patient: string,
    { field, text }: ClinicalEntry,
    giveBack?: string,
  ): Promise<boolean> => {
    const mark = sendingKey(patient, field, text);
    sending.current.add(mark);
    const key = `saving:${field}:${text}`;
    setSaving((current) => [...current, { patientId: patient, field, text, key }]);
    const writing = create.mutateAsync({
      patientId: patient,
      kind: clinicalKindOf(field),
      text,
    });
    guardUnsentWork(writing);
    try {
      const note = await writing;
      setAdded(withAdded(note.id));
      return true;
    } catch {
      // A dropped answer may hide a note the server kept: read the notes again, so a retry sees
      // it in the list and sends only what is missing (its idempotency key covers the rest).
      void queryClient.invalidateQueries({
        queryKey: clinicalNoteQueryKeys.list(organizationId, patient),
      });
      if (giveBack) giveBackDraft(giveBack, text, CHIP_SEPARATOR);
      return false;
    } finally {
      sending.current.delete(mark);
      setSaving(withoutSaving(key));
    }
  };

  return {
    readable,
    isLoading: readable && notes.isPending && failure === null,
    failure,
    items,
    add: (field, text) => {
      if (!patientId || sending.current.has(sendingKey(patientId, field, text))) return;
      void save(patientId, { field, text }, clinicalDraftKey(patientId, field));
    },
    addAll: async (entries) => {
      if (!patientId) return [];
      const fresh = entries.filter((entry, index) => {
        const repeat = entries
          .slice(0, index)
          .some(
            (other) => other.field === entry.field && sameText(other.text, entry.text),
          );
        return !repeat && !held(entry.field, entry.text);
      });
      // Marked before the first await, so a call right behind this one skips them.
      const saved = await Promise.all(fresh.map((entry) => save(patientId, entry)));
      return fresh.filter((_entry, index) => !saved[index]);
    },
    remove: async (chip) => {
      if (!patientId || chip.pending) return false;
      setRemoving((current) => new Set(current).add(chip.id));
      try {
        await removeNote.mutateAsync({ patientId, noteId: chip.id });
        return true;
      } catch {
        // Refused: the error toasted, and the chip shows again.
        return false;
      } finally {
        setRemoving((current) => without(current, chip.id));
      }
    },
    restore: (chip) => {
      if (patientId) restoreNote.mutate({ patientId, noteId: chip.id });
    },
  };
}
