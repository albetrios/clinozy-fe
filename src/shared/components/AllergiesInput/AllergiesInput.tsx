import { type KeyboardEvent, type Ref, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { isolateValues } from '@/lib/bidi-isolate.ts';
import { occurrenceKeys } from '@/lib/occurrence-keys.ts';
import {
  addAllergies,
  ALLERGY_BREAK,
  allergyItemsOf,
  NOT_ASKED_ALLERGIES,
  type PatientAllergies,
  removeAllergy,
} from '@/shared/api/app/patient-allergies.ts';
import {
  DrawerChips,
  DrawerFieldError,
  drawerFieldErrorId,
  DrawerInput,
} from '@/shared/components/DrawerField/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';

import { ALLERGIES_KEYS, ALLERGIES_NS } from './allergies-input.constants.ts';
import { useAllergyProblem } from './use-allergy-problem.ts';

const K = ALLERGIES_KEYS;

/** What the input holds: the allergies, and the text typed but not added yet. */
export interface AllergiesEntry {
  allergies: PatientAllergies;
  draft: string;
}

/** Props of {@link AllergiesInput}. */
export interface AllergiesInputProps {
  /** The text box's id, for the field's label. */
  id: string;
  /** Names the box where no visible label does. */
  inputLabel?: string;
  value: AllergiesEntry;
  onChange: (value: AllergiesEntry) => void;
  /** Offer "No known allergies" — not where the server's answer has no such mark. */
  canMarkNone?: boolean;
  /** The server's word on the field; the limits are said here. */
  error?: string;
  /** The parts are `-chip`, `-remove-<n>`, `-input`, `-add`, `-none`. */
  testId: string;
}

/** The text up to its last break, and what is still being typed after it. */
function splitTyped(text: string): { complete: string; rest: string } {
  const pieces = text.split(ALLERGY_BREAK);
  const rest = pieces.at(-1) ?? '';
  return { complete: text.slice(0, text.length - rest.length), rest: rest.trimStart() };
}

/** The listed allergies in the danger tone, each with its ×. */
function AllergyChips({
  items,
  onRemove,
  listRef,
  testId,
}: {
  items: readonly string[];
  onRemove: (index: number) => void;
  listRef: Ref<HTMLUListElement>;
  testId: string;
}) {
  const { t } = useTranslation(ALLERGIES_NS);
  const keys = occurrenceKeys(items);
  if (items.length === 0) return null;
  return (
    <ul ref={listRef} aria-label={t(K.label)} className="flex min-w-0 flex-wrap gap-1.5">
      {items.map((name, index) => (
        <li
          key={keys[index]}
          data-slot="pill"
          data-testid={`${testId}-chip`}
          className="bg-destructive/10 text-destructive text-detail inline-flex min-h-7 max-w-full min-w-0 items-start gap-0.5 rounded-full py-0.5 ps-2.75 pe-0.5 leading-6 font-medium"
        >
          <span dir="auto" className="min-w-0 [overflow-wrap:anywhere]">
            {name}
          </span>
          <button
            type="button"
            onClick={() => onRemove(index)}
            aria-label={t(K.remove, isolateValues({ name }))}
            data-slot="pill"
            data-testid={`${testId}-remove-${index + 1}`}
            className="hover:bg-destructive/10 flex size-6 flex-none items-center justify-center rounded-full leading-none disabled:pointer-events-none disabled:opacity-50"
          >
            <span aria-hidden="true">×</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** "No known allergies" and the line that says where the file stands: "Not asked yet", or why it is off. */
function NoneKnownChoice({
  allergies,
  blocked,
  offered,
  onPick,
  statusId,
  testId,
}: {
  allergies: PatientAllergies;
  /** An allergy is listed or typed: the two never stand together. */
  blocked: boolean;
  offered: boolean;
  onPick: (allergies: PatientAllergies) => void;
  statusId: string;
  testId: string;
}) {
  const { t } = useTranslation(ALLERGIES_NS);
  let words: string | null = null;
  if (blocked) words = offered ? t(K.removeFirst) : null;
  else if (allergies.state === 'notAsked') words = t(K.notAsked);
  const status = (
    <span id={statusId} className="text-muted-foreground text-xs">
      {words}
    </span>
  );
  if (!offered) return status;
  return (
    <DrawerChips<'noneKnown'>
      label={t(K.noneKnown)}
      options={[{ value: 'noneKnown', label: t(K.noneKnown), tone: 'sage' }]}
      value={allergies.state === 'noneKnown' ? 'noneKnown' : null}
      clearable
      disabled={blocked}
      onChange={(picked) => onPick(picked ? { state: 'noneKnown' } : NOT_ASKED_ALLERGIES)}
      describedBy={statusId}
      trailing={status}
      testId={testId}
    />
  );
}

/**
 * A patient's allergies, written (bug 69): each a removable chip, a box that adds one on Enter, a
 * comma or Add (a pasted list adds each), and "No known allergies" — off while an allergy is listed
 * or typed, so a press never deletes one. With neither, "Not asked yet". A repeat is not added; past
 * a limit the text stays in the box with the reason. The caller keeps the typed text and saves it
 * with the rest (`addAllergies`). A hidden list draws nothing.
 */
export function AllergiesInput({
  id,
  inputLabel,
  value,
  onChange,
  canMarkNone = true,
  error,
  testId,
}: AllergiesInputProps) {
  const { t } = useTranslation(ALLERGIES_NS);
  const problemOf = useAllergyProblem();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  /** The chip removed last: its neighbour takes the focus once it is gone. */
  const removedAt = useRef<number | null>(null);
  const [said, setSaid] = useState('');

  const { allergies, draft } = value;
  const items = allergyItemsOf(allergies);
  useLayoutEffect(() => {
    const index = removedAt.current;
    if (index === null) return;
    removedAt.current = null;
    const buttons = listRef.current?.querySelectorAll('button') ?? [];
    (buttons[Math.min(index, buttons.length - 1)] ?? inputRef.current)?.focus();
  }, [items.length]);

  if (allergies.state === 'hidden') return null;

  /** Adds `text`, `rest` staying in the box; past a limit everything stays there. */
  const add = (text: string, rest = '') => {
    const next = addAllergies(allergies, text);
    if (next.problem) {
      onChange({ allergies, draft: text + rest });
      return;
    }
    onChange({ allergies: next.allergies, draft: rest });
    const names = allergyItemsOf(next.allergies).slice(items.length);
    if (names.length > 0) {
      setSaid(t(K.said.added, isolateValues({ names: names.join(', ') })));
    } else if (text.replace(ALLERGY_BREAK, '').trim()) {
      setSaid(t(K.said.already));
    }
  };
  const type = (text: string) => {
    if (!ALLERGY_BREAK.test(text)) {
      onChange({ allergies, draft: text });
      return;
    }
    const { complete, rest } = splitTyped(text);
    add(complete, rest);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // ⌘ / Ctrl Enter is the drawer's Save, which takes the typed text along.
    if (event.key !== 'Enter' || event.metaKey || event.ctrlKey) return;
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    add(draft);
  };
  const remove = (index: number) => {
    removedAt.current = index;
    onChange({ allergies: removeAllergy(allergies, index), draft });
    setSaid(t(K.said.removed, isolateValues({ name: items[index] ?? '' })));
  };

  const isDraftBlank = draft.trim() === '';
  const isBlocked = items.length > 0 || !isDraftBlank;
  const message = error ?? problemOf(allergies, draft) ?? undefined;
  const statusId = `${id}-status`;
  return (
    <div data-testid={testId} className="flex min-w-0 flex-col gap-2">
      <AllergyChips items={items} onRemove={remove} listRef={listRef} testId={testId} />
      <div className="flex min-w-0 gap-2">
        <DrawerInput
          ref={inputRef}
          id={id}
          value={draft}
          onChange={(event) => {
            const text = event.currentTarget.value;
            // An input method's own comma waits for its word (`onCompositionEnd`)
            if ((event.nativeEvent as InputEvent).isComposing) {
              onChange({ allergies, draft: text });
            } else {
              type(text);
            }
          }}
          onCompositionEnd={(event) => type(event.currentTarget.value)}
          onKeyDown={onKeyDown}
          placeholder={t(K.placeholder)}
          autoComplete="off"
          aria-label={inputLabel}
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? `${drawerFieldErrorId(id)} ${statusId}` : statusId}
          data-testid={`${testId}-input`}
          className="min-w-0 flex-1"
        />
        <Button
          type="button"
          variant="outline"
          disabled={isDraftBlank}
          onClick={() => {
            inputRef.current?.focus();
            add(draft);
          }}
          data-testid={`${testId}-add`}
          className="h-9 flex-none"
        >
          {t(K.add)}
        </Button>
      </div>
      <DrawerFieldError id={drawerFieldErrorId(id)} message={message} />
      <NoneKnownChoice
        allergies={allergies}
        blocked={isBlocked}
        offered={canMarkNone}
        onPick={(next) => onChange({ allergies: next, draft: '' })}
        statusId={statusId}
        testId={`${testId}-none`}
      />
      <p role="status" className="sr-only">
        {said}
      </p>
    </div>
  );
}
