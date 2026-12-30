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
  type SmartNoteReading,
} from './smart-note.ts';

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
 * patient's, kept while another section is open.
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
  // One "Add" at a time: Enter and the button can both fire while the words load.
  const applying = useRef(false);

  useEffect(() => {
    // Warm-up only: "Add" loads them again and reports a failure itself.
    loadSmartNoteReading(locale).catch(() => undefined);
  }, [locale]);

  const apply = async () => {
    if (applying.current) return;
    applying.current = true;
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
    } finally {
      applying.current = false;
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
    // What was typed while the words loaded stays.
    if (readDraft(draftKey) === typed) {
      setNote('');
      if (keepsMedicines) giveBackDraft(draftKey, medicines.join(', '));
    }
    const added = keepsMedicines ? found.chips.length : count;
    // "Added" is said once it is true; the words of a refused one come back into the box.
    void lists.addAll(found.chips).then((refused) => {
      if (added > refused) {
        notify.success(t(TIMELINE_KEYS.clinical.added, { count: added - refused }));
      }
    });
    if (keepsMedicines) {
      notify.info(
        t(
          TIMELINE_KEYS.clinical.medicinesKept,
          isolateValues({ name: file ? patientName(file.patient) : '' }),
        ),
      );
    } else if (medicines.length > 0) {
      void navigate({
        ...organizationPrescriptionCreate(organizationSlug, patientId),
        search: { medicines },
      });
    }
  };

  return { note, setNote, apply };
}
