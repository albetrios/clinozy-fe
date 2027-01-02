import { type ReactNode, type RefObject, useRef, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { isolateValues } from '@/lib/bidi-isolate.ts';
import type { PrescriptionRecord } from '@/shared/api/app/prescriptions-contracts.ts';
import type { ItemsRowContext } from '@/shared/forms/ItemsField/index.ts';
import { useViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { useViewportWidth } from '@/shared/hooks/useViewportWidth/index.ts';
import { notify } from '@/shared/notify/index.ts';

import type { RxAllergyMatch } from '../../../shared/rx-allergy.ts';
import { RX_KEYS, RX_NS } from '../../prescriptions.constants.ts';
import { RxAllergyBand } from './rx-allergy-band.tsx';
import { rxComposerColumns } from './rx-composer-columns.ts';
import {
  missingRxLines,
  type RxFormLine,
  type RxFormValues,
  rxItemOf,
  rxRepeatedLineOf,
} from './rx-form.ts';
import type { RxPadRefs, RxPadState } from './rx-medicines-field.tsx';
import { RxSidekick } from './rx-sidekick.tsx';
import { previousRxOf, rxChangesSince } from './rx-since-last.ts';
import { RxPadHold, type RxPadSaveHold } from './RxPadHold/index.ts';
import { useRxAddLines } from './use-rx-add-lines.ts';
import type { RxAllergyGuard } from './use-rx-allergy-guard.tsx';

/** The drawer's composer: the Pad, the sidekick, the band, the row warnings and the save. */
export interface RxComposer {
  pad: RxPadState;
  /**
   * Text the form does not hold yet — an allergy typed or on its way, lines in the Rx Pad (bug
   * 158): closing the drawer asks ("Discard changes?") before it is lost.
   */
  hasUnsavedText: boolean;
  /** The Pad's question at a save (bug 158): add its lines and save, or save without them. */
  padHold: ReactNode;
  /** The open Pad's root and its toggle: Esc closes the Pad and gives the toggle the focus. */
  padRefs: RxPadRefs;
  /** The quick line's input. */
  quickLineRef: RefObject<HTMLInputElement | null>;
  /** What takes the focus on open: the quick line for a new prescription on Medicines (D9). */
  initialFocusRef: RefObject<HTMLInputElement | null> | undefined;
  /** The quick line takes the focus on open. */
  focusesLine: boolean;
  matches: RxAllergyMatch[];
  /** The patient's saved allergies, as the Pad reads them; null when hidden. */
  allergies: readonly string[] | null;
  /** An allergy typed or on its way in the sidekick: closing the drawer would lose it. */
  hasUnsavedAllergy: boolean;
  /** The allergy band under the header; undefined without allergies on file. */
  band: ReactNode | undefined;
  /** The sidekick column from `xl`. */
  aside: { content: ReactNode; width: number } | undefined;
  /** The drawer's width with the column; undefined below `xl` (the drawer's own 1040). */
  panelWidth: number | undefined;
  /** The folded sidekick card above the steps, below `xl`. */
  card: ReactNode;
  /** The allergy warning under a matching row (change-prescription-writing D7). */
  rowFooter: (row: ItemsRowContext<RxFormValues, 'items'>) => ReactNode;
  /**
   * Quick fill's "Repeat last Rx" and kits: adds the medicines not written yet after the typed
   * lines, and the advice when none is typed — and says what it added.
   */
  fill: (from: { lines: readonly RxFormLine[]; advice?: string | null }) => void;
  /** The drawer's Esc: an open Pad holding the focus closes first. */
  onEscapeKeyDown: (event: KeyboardEvent) => void;
}

/**
 * The prescription composer's state and parts (feat-prescription-composer
 * KICKOFF §6.4–§6.5; change-prescription-writing §6.2–§6.3): the Rx Pad's
 * open state and its Esc; the allergy matches against the patient's own list,
 * the band and each matching row's warning (`useRxAllergyGuard`, which holds the
 * save too); the changes since the previous prescription,
 * with "Continue", and the earlier prescriptions, with Add; and where the
 * sidekick sits — the drawer's column from `xl`, a folded card below. The Pad's text is the
 * drawer's (folding the Pad keeps it); its question at a save shows here (bug 158).
 */
export function useRxComposer({
  form,
  items,
  record,
  history,
  guard,
  isWriting,
  writable,
  editsAllergies,
  focusLine,
  padHold,
}: {
  form: UseFormReturn<RxFormValues>;
  /** The Pad's text and the save's question about it (`useRxPadSaveHold`). */
  padHold: RxPadSaveHold;
  /** The form's lines as they stand. */
  items: readonly RxFormLine[];
  /** The prescription the drawer holds; null for a new one. */
  record: PrescriptionRecord | null;
  /** The patient's prescriptions, newest first. */
  history: readonly PrescriptionRecord[];
  /** The patient's allergies and the lines that match them. */
  guard: RxAllergyGuard;
  /**
   * The prescription is on its way: an allergy written now could not hold it any more, and the
   * Rx Pad is read-only (with the allergy check, `guard.isChecking`).
   */
  isWriting: boolean;
  /** The drawer saves (a new one, or a draft an approver changes). */
  writable: boolean;
  /** The member may edit the patient (`patient:update`). */
  editsAllergies: boolean;
  /** The quick line takes the focus on open — a new prescription opening on Medicines. */
  focusLine: boolean;
}): RxComposer {
  const { t } = useTranslation(RX_NS);
  const [padOpen, setPadOpen] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const desktop = useViewportTier() === 'desktop';
  const columns = rxComposerColumns(useViewportWidth());

  // The save checks or writes: the Pad takes nothing it would not see (bug 158, M2)
  padHold.lock(isWriting || guard.isChecking);

  const { patientAllergies, matches, quickLineRef } = guard;
  const { allergies } = patientAllergies;
  const changes = rxChangesSince(items, previousRxOf(history, record));

  const { addLines } = useRxAddLines(form);
  const onContinue = (line: RxFormLine) => {
    // Copied as Repeat copies it: a tube counted by the day before is one
    if (addLines([rxRepeatedLineOf(rxItemOf(line))]).length === 0) return;
    notify.success(
      t(RX_KEYS.sidekick.continued, isolateValues({ name: line.medicineName })),
    );
  };
  const addAndSay = (lines: readonly RxFormLine[]) => {
    const added = addLines(lines);
    const [only] = added;
    if (!only) return;
    notify.success(
      added.length === 1
        ? t(RX_KEYS.quick.added, isolateValues({ name: only.medicineName }))
        : t(RX_KEYS.pad.added, { count: added.length }),
    );
  };
  const fill: RxComposer['fill'] = ({ lines, advice }) => {
    const missing = missingRxLines(form.getValues('items'), lines);
    const fillsAdvice = Boolean(advice?.trim()) && form.getValues('advice').trim() === '';
    if (fillsAdvice) form.setValue('advice', advice ?? '', { shouldDirty: true });
    if (missing.length > 0) addAndSay(missing);
    else if (fillsAdvice) notify.success(t(RX_KEYS.quickFill.adviceAdded));
    else notify.info(t(RX_KEYS.quickFill.nothingNew));
  };
  const sidekick = (layout: 'column' | 'card') => (
    <RxSidekick
      allergies={patientAllergies}
      editsAllergies={editsAllergies && writable}
      isWriting={isWriting}
      matches={matches}
      changes={changes}
      earlier={history.filter((prescription) => prescription.id !== record?.id)}
      lines={items}
      readOnly={!writable}
      onContinue={onContinue}
      onAddEarlier={addAndSay}
      layout={layout}
    />
  );

  return {
    pad: { open: padOpen, onOpenChange: setPadOpen },
    hasUnsavedText: patientAllergies.isUnsaved || padHold.hasPadText,
    padHold: <RxPadHold {...padHold.question} />,
    padRefs: { panelRef, toggleRef },
    quickLineRef,
    initialFocusRef: focusLine && writable ? quickLineRef : undefined,
    focusesLine: focusLine && writable,
    matches,
    allergies,
    hasUnsavedAllergy: patientAllergies.isUnsaved,
    band:
      allergies && allergies.length > 0 ? (
        <RxAllergyBand allergies={allergies} matches={matches} />
      ) : undefined,
    aside: desktop ? { content: sidekick('column'), width: columns.aside } : undefined,
    panelWidth: desktop ? columns.panel : undefined,
    card: desktop ? null : sidekick('card'),
    rowFooter: guard.rowFooter,
    fill,
    onEscapeKeyDown: (event) => {
      if (padOpen && panelRef.current?.contains(document.activeElement)) {
        event.preventDefault();
        setPadOpen(false);
        toggleRef.current?.focus();
      }
    },
  };
}
