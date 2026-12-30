import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { isolateValues } from '@/lib/bidi-isolate.ts';
import { patientName, type PatientRecord } from '@/shared/api/app/patients-contracts.ts';
import type { RxCatalog } from '@/shared/api/app/prescriptions-contracts.ts';
import type { ItemsRowContext } from '@/shared/forms/ItemsField/index.ts';
import { notify } from '@/shared/notify/index.ts';

import { type RxAllergyMatch, rxAllergyMatches } from '../../../shared/rx-allergy.ts';
import { RX_KEYS, RX_NS } from '../../prescriptions.constants.ts';
import {
  emptyRxLine,
  namedRxLines,
  type RxFormLine,
  type RxFormValues,
} from './rx-form.ts';
import { RxRowAllergy } from './rx-row-allergy.tsx';
import { type RxAllergies, useRxAllergies } from './use-rx-allergies.ts';

/** What holds a save back says so in one toast. */
const HELD_TOAST = { id: 'rx-allergy-held' };

/** A Keep is remembered by the medicine's name: a changed medicine is warned again. */
const keepKey = (name: string) => name.trim().toLowerCase();

/** The allergies each medicine was kept despite, by {@link keepKey}. */
type KeptMedicines = ReadonlyMap<string, readonly string[]>;

/** Kept knowingly despite every allergy it matches — one written since warns again (bug 69). */
const isKept = (kept: KeptMedicines, match: RxAllergyMatch) => {
  const known = kept.get(keepKey(match.medicineName));
  return known !== undefined && match.allergies.every((name) => known.includes(name));
};

/**
 * The allergy answers (D7): Keep per medicine and the allergies it matched, Remove drops the line, and
 * a held save that brings the first unanswered warning into view — its focus
 * asked for once, so a warning added later never takes it unasked.
 */
function useRxAllergyAnswers({
  form,
  matches,
  writable,
  quickLineRef,
}: {
  form: UseFormReturn<RxFormValues>;
  matches: readonly RxAllergyMatch[];
  writable: boolean;
  quickLineRef: RefObject<HTMLInputElement | null>;
}) {
  const [kept, setKept] = useState<KeptMedicines>(() => new Map());
  // A held save rings the first unanswered warning from then on, and asks for the focus once.
  const [held, setHeld] = useState(false);
  const [focusPending, setFocusPending] = useState(false);
  const unansweredOf = (among: readonly RxAllergyMatch[]) =>
    writable ? among.filter((match) => !isKept(kept, match)) : [];
  const unanswered = unansweredOf(matches);
  const keep = ({ medicineName, allergies }: RxAllergyMatch, next: boolean) =>
    setKept((current) => {
      const updated = new Map(current);
      if (next) updated.set(keepKey(medicineName), allergies);
      else updated.delete(keepKey(medicineName));
      return updated;
    });
  const remove = (index: number) => {
    const items = form.getValues('items').filter((_, position) => position !== index);
    form.setValue('items', items.length > 0 ? items : [emptyRxLine()], {
      shouldDirty: true,
    });
    quickLineRef.current?.focus();
  };
  const rowFooter = (row: ItemsRowContext<RxFormValues, 'items'>) => {
    const match = matches.find((candidate) => candidate.index === row.index);
    if (!match) return null;
    const first = unanswered[0]?.index === match.index;
    return (
      <RxRowAllergy
        match={match}
        kept={isKept(kept, match)}
        readOnly={!writable}
        emphasized={held && first}
        focusNow={focusPending && first}
        onFocused={() => setFocusPending(false)}
        onKeep={(next) => keep(match, next)}
        onRemove={() => remove(match.index)}
      />
    );
  };
  return {
    unansweredOf,
    rowFooter,
    hold: () => {
      setHeld(true);
      setFocusPending(true);
    },
  };
}

/** The allergy guard of the drawer: the patient's allergies, the lines that match, and the save's gate. */
export interface RxAllergyGuard {
  patientAllergies: RxAllergies;
  matches: RxAllergyMatch[];
  /** The allergy warning under a matching row (change-prescription-writing D7). */
  rowFooter: (row: ItemsRowContext<RxFormValues, 'items'>) => ReactNode;
  /** The quick line's input: it takes the focus when a warned row is removed. */
  quickLineRef: RefObject<HTMLInputElement | null>;
  /** {@link RxAllergyGuard.holdBack} waits for an answer: the drawer shows "Saving…". */
  isChecking: boolean;
  /**
   * The gate of every save — the footer's buttons, ⌘ / Ctrl Enter and the failure toast's Retry
   * (`useDrawerSave`). True holds it back, having said why.
   */
  holdBack: () => boolean | Promise<boolean>;
}

/**
 * The allergy guard (feat-prescription-composer D8, change-prescription-writing D7, bug 69). No
 * prescription goes for an allergic patient without its warning shown (PF22, PF24): a save first
 * saves an allergy still typed, else reads the patient's again, then holds on a match not yet
 * answered. After each wait it looks again: an allergy added meanwhile is saved and checked,
 * text still being typed stops the save, for the person to finish. It only warns: Keep answers, a read without an answer goes on, and medicines the store could not
 * read hold a save once.
 */
export function useRxAllergyGuard({
  form,
  items,
  patient,
  catalog,
  isStoreUnread = false,
  writable,
  editsAllergies,
  openMedicines,
}: {
  form: UseFormReturn<RxFormValues>;
  /** The form's lines as they stand. */
  items: readonly RxFormLine[];
  /** The patient as the file reads them. */
  patient: PatientRecord;
  /** The medicines with the store's compositions; undefined while they are read. */
  catalog: RxCatalog | undefined;
  /** The store could not be read: the lines are matched by their names alone. */
  isStoreUnread?: boolean;
  /** The drawer saves (a new one, or a draft an approver changes). */
  writable: boolean;
  /** The member may edit the patient (`patient:update`) — a role can change while the drawer is open. */
  editsAllergies: boolean;
  /** Opens the Medicines step — a held save shows its warning there. */
  openMedicines: () => void;
}): RxAllergyGuard {
  const { t } = useTranslation(RX_NS);
  const quickLineRef = useRef<HTMLInputElement>(null);
  const patientAllergies = useRxAllergies(patient);
  const matchesOf = (lines: readonly RxFormLine[], list: readonly string[] | null) =>
    rxAllergyMatches(lines, catalog?.medicines ?? [], list);
  const matches = matchesOf(items, patientAllergies.allergies);
  const answers = useRxAllergyAnswers({ form, matches, writable, quickLineRef });
  const [isChecking, setIsChecking] = useState(false);
  const checking = useRef(false);
  const saidUnread = useRef(false);
  /** The typed allergy the member was told their role cannot save. */
  const saidLost = useRef('');

  /** Whether the saved list holds the save now — and says why. */
  const isHeldNow = (): boolean => {
    const { allergies } = patientAllergies.now();
    if (!allergies?.length) return false;
    if (!catalog) {
      notify.info(t(RX_KEYS.rowAllergy.reading));
      return true;
    }
    const [first] = answers.unansweredOf(matchesOf(form.getValues('items'), allergies));
    if (first) {
      openMedicines();
      answers.hold();
      notify.warning(
        t(RX_KEYS.rowAllergy.held, isolateValues({ medicine: first.medicineName })),
        HELD_TOAST,
      );
      return true;
    }
    if (!isStoreUnread || saidUnread.current) return false;
    saidUnread.current = true;
    notify.warning(t(RX_KEYS.rowAllergy.unchecked), HELD_TOAST);
    return true;
  };
  // A save that has waited looks with the answers and the medicines of the last render, not of its press.
  const latest = useRef({ isHeldNow, editsAllergies });
  useLayoutEffect(() => {
    latest.current = { isHeldNow, editsAllergies };
  });

  // A check can outlive its drawer (the app navigated away): then nothing is sent, and it
  // says whose: another patient's file may be open.
  const isGone = useRef(false);
  useEffect(() => {
    isGone.current = false;
    return () => {
      isGone.current = true;
    };
  }, []);

  /** Text typed since the press may be half a word: it is never stored, the person ends it. */
  const isUnfinished = (hasWaited: boolean): boolean => {
    const { hasDraft, isComposing } = patientAllergies.now();
    if (!(isComposing || (hasWaited && hasDraft))) return false;
    patientAllergies.boxRef.current?.focus();
    notify.warning(t(RX_KEYS.rowAllergy.finishTyping), HELD_TOAST);
    return true;
  };

  /** A typed allergy the member's role can no longer save is said once; the next save goes without it. */
  const saysLost = (): boolean => {
    const { draft, isWriting } = patientAllergies.now();
    // What is on its way may still come back to the box: it is said with that
    if (isWriting || draft === '' || saidLost.current === draft) return false;
    saidLost.current = draft;
    notify.warning(
      t(RX_KEYS.rowAllergy.rightLost, isolateValues({ allergy: draft })),
      HELD_TOAST,
    );
    return true;
  };

  /**
   * Saves what is typed, for a member who may, and waits for what is on its way whatever the role
   * is now: the server may still take it. False when it was not saved, and said; null when there
   * is nothing to wait for.
   */
  const settling = (canWrite: boolean): Promise<boolean> | null => {
    const { isUnsaved, isWriting } = patientAllergies.now();
    if (canWrite) return isUnsaved ? patientAllergies.saveTyped() : null;
    if (!isWriting) return null;
    return patientAllergies.settle().then((isSaved) => {
      if (!isSaved) saysLost();
      return isSaved;
    });
  };

  const isHeld = async (): Promise<boolean> => {
    let isFresh = false;
    let hasWaited = false;
    while (!isGone.current) {
      const canWrite = latest.current.editsAllergies;
      if (canWrite ? isUnfinished(hasWaited) : saysLost()) return true;
      const saving = settling(canWrite);
      if (saving) {
        if (!(await saving)) return true;
        // The save's answer is the list as the server holds it
        isFresh = true;
      } else if (latest.current.isHeldNow()) {
        return true;
      } else if (isFresh) {
        return false;
      } else {
        await patientAllergies.readAgain();
        isFresh = true;
      }
      hasWaited = true;
    }
    notify.error(
      t(RX_KEYS.save.notSaved, isolateValues({ name: patientName(patient) })),
      HELD_TOAST,
    );
    return true;
  };

  return {
    patientAllergies,
    matches,
    rowFooter: answers.rowFooter,
    quickLineRef,
    isChecking,
    holdBack: () => {
      // A second press while the first one's check runs
      if (checking.current || isGone.current) return true;
      // Without a medicine the save asks for one: there is nothing to check
      if (namedRxLines(form.getValues('items')).length === 0) return false;
      const { allergies, isWriting } = patientAllergies.now();
      if (allergies === null && !isWriting) return saysLost();
      checking.current = true;
      setIsChecking(true);
      return isHeld().then((held) => {
        checking.current = false;
        setIsChecking(false);
        return held;
      });
    },
  };
}
