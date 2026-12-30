import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';

import { isolateValues } from '@/lib/bidi-isolate.ts';
import { occurrenceKeys } from '@/lib/occurrence-keys.ts';
import { cn } from '@/lib/utils.ts';
import type { PatientAllergies } from '@/shared/api/app/patient-allergies.ts';
import { ShieldCheck, TriangleAlert } from '@/shared/icons/index.ts';

import { ALLERGIES_KEYS, ALLERGIES_NS } from './allergies-input.constants.ts';

const K = ALLERGIES_KEYS;

/** Listed allergies in the danger tone, a long one wrapping — each with its × where it can be removed. */
export function AllergyChips({
  items,
  onRemove,
  listRef,
  testId,
}: {
  items: readonly string[];
  onRemove?: (index: number) => void;
  listRef?: Ref<HTMLUListElement>;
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
          className={cn(
            'bg-destructive/10 text-destructive text-detail inline-flex min-h-7 max-w-full min-w-0 items-start rounded-full py-0.5 leading-6 font-medium',
            onRemove ? 'gap-0.5 ps-2.75 pe-0.5' : 'gap-1 px-2.75',
          )}
        >
          {onRemove ? null : (
            <TriangleAlert aria-hidden="true" className="mt-1.5 size-3 flex-none" />
          )}
          <span dir="auto" className="min-w-0 [overflow-wrap:anywhere]">
            {name}
          </span>
          {onRemove ? (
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
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * A patient's allergies, read: the list, "No known allergies" once somebody asked, or "Not asked
 * yet" — never one for the other. A hidden list draws nothing.
 */
export function AllergiesRead({
  allergies,
  testId,
}: {
  allergies: PatientAllergies;
  testId: string;
}) {
  const { t } = useTranslation(ALLERGIES_NS);
  if (allergies.state === 'hidden') return null;
  if (allergies.state === 'listed') {
    return <AllergyChips items={allergies.items} testId={testId} />;
  }
  const isNone = allergies.state === 'noneKnown';
  return (
    <p
      data-testid={`${testId}-${allergies.state}`}
      className="text-detail text-muted-foreground flex items-center gap-1.5"
    >
      {isNone ? (
        <ShieldCheck aria-hidden="true" className="text-success size-3.5 flex-none" />
      ) : null}
      {t(isNone ? K.noneKnown : K.notAsked)}
    </p>
  );
}
