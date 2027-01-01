import { useNavigate, useParams } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { isolateValues } from '@/lib/bidi-isolate.ts';
import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import { organizationPrescriptionCreate } from '@/lib/routes/patient-file-builders.ts';
import { patientName } from '@/shared/api/app/patients-contracts.ts';
import { passesPatientFileGate } from '@/shared/app/patient-file-sections.ts';
import { reportError } from '@/shared/errors/errorHandler.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useIsUncovered } from '@/shared/hooks/useIsStillAt/index.ts';
import {
  giveBackDraft,
  readDraft,
  useKeptDraft,
} from '@/shared/hooks/useKeptDraft/index.ts';
import { useRxCatalog } from '@/shared/hooks/usePrescriptions/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useLocaleStore } from '@/shared/store/useLocaleStore/index.ts';

import {
  type ClinicalLists,
  smartNoteDraftKey,
} from '../../../shared/hooks/useClinicalLists/index.ts';
import { usePatientFileContext } from '../../../shared/patient-file-context.ts';
import { TIMELINE_KEYS, TIMELINE_NS } from '../../timeline.constants.ts';
import {
  loadSmartNoteReading,
  parseSmartNote,
  type SmartNoteChip,
  type SmartNoteReading,
} from './smart-note.ts';

/**
 * What a refused chip's note gives back: the parts of `typed` the refused chips came from, each
 * once, in the order they were typed — a chip without one gives its label.
 */
function typedParts(typed: string, refused: readonly SmartNoteChip[]): string {
  const at = (part: string) => {
    const index = typed.indexOf(part);
    return index === -1 ? typed.length : index;
  };
  const parts = [...new Set(refused.map((chip) => chip.source || chip.text))];
  parts.sort((one, other) => at(one) - at(other));
  return parts.join(', ');
}

/** The smart note's text and what "Add" does with it. */
export interface SmartNote {
  note: string;
  setNote: (note: string) => void;
  /** Read the note — resolves once its chips are filed (or why not is said). */
  apply: () => Promise<void>;
}

/**
 * The Overview's smart note (KICKOFF §6.6; H:4917–4920 — the prototype's
 * "Add" called a handler it never defined, so the build wires it to the VM's
 * `apply`): a local keyword parser, not AI (Q15) — read with the UI
 * language's words, then English (L-64), the words it recognises become
 * Complaints, Diagnosis and Suggested chips at once, each its own clinical
 * note (one `POST` a chip, api-integration §5.4; "3 items added from your
 * note"); the medicines it names open New
 * prescription with a line each — never an Rx saved silently, the Rx gate
 * deciding (`S:35`; AMBER A-F5); nothing → "Nothing recognised yet". The
 * language's words load while the note is typed; if they cannot, "Add" says
 * so with a Retry rather than claim it recognised nothing. Read after the person left the page, or opened a form over it, its
 * medicines stay in the note, and it says so (bug 62). The text is the
 * patient's, kept while another section is open. What it read leaves the box,
 * what it did not understand stays (bug 103); a refused save gives back the
 * part that was typed, and "added" counts only what the server kept (bug 102).
 */
export function useSmartNote(lists: ClinicalLists): SmartNote {
  const { t } = useTranslation(TIMELINE_NS);
  const navigate = useNavigate();
  const isUncovered = useIsUncovered();
  const { organizationSlug = '' } = useParams({ strict: false });
  const { patientId, file } = usePatientFileContext();
  const access = useAppAccess();
  const locale = useLocaleStore((state) => state.locale);
  const writesRx = access.isResolved && passesPatientFileGate(access, 'prescriptions');
  const catalog = useRxCatalog(writesRx ? patientId : '');
  const draftKey = smartNoteDraftKey(patientId);
  const [note, setNote] = useKeptDraft(draftKey);
  // One "Add" at a time — until its saves are answered: Enter and the button can both fire,
  // and a slow line must not send a chip twice (bug 102).
  const applying = useRef(false);

  useEffect(() => {
    // Warm-up only: "Add" loads them again and reports a failure itself.
    loadSmartNoteReading(locale).catch(() => undefined);
  }, [locale]);

  /** The medicines a note named stay in it: say so. */
  const sayMedicinesKept = () => {
    notify.info(
      t(
        TIMELINE_KEYS.clinical.medicinesKept,
        isolateValues({ name: file ? patientName(file.patient) : '' }),
      ),
    );
  };

  /** New prescription with a line for each medicine the note named. */
  const prescribeMedicines = (medicines: string[]) => {
    if (medicines.length === 0) return;
    void navigate({
      ...organizationPrescriptionCreate(organizationSlug, patientId),
      search: { medicines },
    });
  };

  /** Read the note and file what it names — `applying` held by the caller. */
  const fileNote = async () => {
    // As it stands now: a failure's Retry may come after more was typed.
    const typed = readDraft(draftKey);
    let reading: SmartNoteReading;
    try {
      reading = await loadSmartNoteReading(locale);
    } catch (error) {
      reportError(error, { scope: 'patient-file.smartNote.words', locale });
      notify.error(t(ERRORS_KEYS.frontend.query.loadFailed, { ns: ERRORS_NS }), {
        action: {
          label: t(ERRORS_KEYS.frontend.query.retry, { ns: ERRORS_NS }),
          onClick: () => void apply(),
        },
      });
      return;
    }
    const names = writesRx ? (catalog.data?.medicines ?? []).map((row) => row.name) : [];
    const found = parseSmartNote(typed, names, reading);
    const count = found.chips.length + found.medicines.length;
    if (count === 0) {
      notify.info(t(TIMELINE_KEYS.clinical.nothing));
      return;
    }
    const { medicines } = found;
    // Left meanwhile, or a form opened over the page: New prescription must not take its place, so
    // the note keeps its medicines.
    const keepsMedicines = medicines.length > 0 && !isUncovered();
    // What was typed while the words loaded stays; what was read leaves the box, the words it did
    // not understand stay in it (bug 103).
    const cleared = readDraft(draftKey) === typed;
    if (cleared) {
      setNote(found.leftover);
      if (keepsMedicines) giveBackDraft(draftKey, medicines.join(', '));
    }
    const added = keepsMedicines ? found.chips.length : count;
    // The chips show at once, as saving; each is its own note.
    const saving = lists.addAll(found.chips);
    if (keepsMedicines) sayMedicinesKept();
    else prescribeMedicines(medicines);
    // "Added" is said once it is true; the typed part of a refused one comes back into the box
    // (bug 102), each part once, before whatever is there now — never only its chip's label.
    const refused = await saving;
    if (cleared && refused.length > 0) {
      giveBackDraft(draftKey, typedParts(typed, refused));
    }
    if (added > refused.length) {
      notify.success(t(TIMELINE_KEYS.clinical.added, { count: added - refused.length }));
    }
  };

  const apply = async () => {
    // Held until every save has its answer: a second "Add" meanwhile sends nothing twice.
    if (applying.current) return;
    applying.current = true;
    try {
      await fileNote();
    } finally {
      applying.current = false;
    }
  };

  return { note, setNote, apply };
}
