import { foldDigits } from '@/lib/number-marks.ts';
import type { BodyPart, RxMeal, RxTiming } from '@/shared/api/app/app-schema.ts';
import type { MedicineForm } from '@/shared/api/app/medicines-contracts.ts';
import type { RxCatalogMedicine } from '@/shared/api/app/prescriptions-contracts.ts';
import {
  quickLineBrowseMatches,
  quickLineMatches,
  quickLineTypedName,
} from '@/shared/components/QuickLine/index.ts';

/*
 * The Rx quick line (KICKOFF §6.6 step 2; `patient-file.md:111`): the
 * prototype's `__czRxMods` grammar (H:3864) — "flu 0-0-1 af 10d" finds
 * Flubolt 400, one at night after meals for ten days, ten in all — over the
 * quick line's one search (H:3789–3797, `quick-line-match.ts`), read with a
 * medicine's composition as its keywords. Pure: the drawer renders the
 * parsed values as pills in its own words.
 */

/** Morning · afternoon · night taps (0–2 each), or "only when needed". */
export type RxDose = readonly [morning: number, afternoon: number, night: number] | 'sos';

/** When a line is taken: around a meal, or a timing (`rx_meal` / `rx_timing`). */
type RxWhen = { kind: 'meal'; meal: RxMeal } | { kind: 'timing'; timing: RxTiming };

/** What the shorthand of a line set. */
export interface RxLineValues {
  dose?: RxDose;
  when?: RxWhen;
  where?: BodyPart;
  /** "10d", "2w". */
  days?: number;
  /** "x8" — never a bare number, which is the medicine's strength ("Azithral 500"). */
  qty?: number;
}

/** A typed line: the words left for the medicine's name, and what the rest set. */
export interface ParsedRxLine {
  words: string[];
  values: RxLineValues;
}

/** od · bd · tds · hs · sos (H:3864 `DS`). */
const DOSE_WORDS: Readonly<Record<string, RxDose>> = {
  od: [1, 0, 0],
  bd: [1, 0, 1],
  tds: [1, 1, 1],
  hs: [0, 0, 1],
  sos: 'sos',
};

/** af · bf · am · pm and their words (H:3864 `WH`). */
const WHEN_WORDS: Readonly<Record<string, RxWhen>> = {
  af: { kind: 'meal', meal: 'after' },
  after: { kind: 'meal', meal: 'after' },
  bf: { kind: 'meal', meal: 'before' },
  before: { kind: 'meal', meal: 'before' },
  am: { kind: 'timing', timing: 'morning' },
  morning: { kind: 'timing', timing: 'morning' },
  night: { kind: 'timing', timing: 'night' },
  pm: { kind: 'timing', timing: 'night' },
};

/** face · scalp · body · hair · underarm (H:3864 `WR`). */
const WHERE_WORDS: Readonly<Record<string, BodyPart>> = {
  face: 'face',
  scalp: 'scalp',
  body: 'body',
  hair: 'hair',
  underarm: 'underarm',
};

const TAPS = /^[0-2]-[0-2]-[0-2]$/;
const DAYS = /^(\d+)d$/;
const WEEKS = /^(\d+)w$/;
const COUNT = /^x\d+$/;

/** Doses a day of a tap dose; none for SOS. */
export function dosesPerDay(dose: RxDose | undefined): number {
  return Array.isArray(dose) ? dose[0] + dose[1] + dose[2] : 0;
}

/** A part's dose: taps or a dose word; `hs` also means at night unless a timing is set. */
function readDose(part: string, values: RxLineValues): boolean {
  if (TAPS.test(part)) {
    const [morning = 0, afternoon = 0, night = 0] = part.split('-').map(Number);
    values.dose = [morning, afternoon, night];
    return true;
  }
  const dose = DOSE_WORDS[part];
  if (!dose) return false;
  values.dose = dose;
  if (part === 'hs') values.when ??= { kind: 'timing', timing: 'night' };
  return true;
}

/** A part's timing, place or days. */
function readWhenWhereDays(part: string, values: RxLineValues): boolean {
  const when = WHEN_WORDS[part];
  const where = WHERE_WORDS[part];
  if (when) values.when = when;
  else if (where) values.where = where;
  else if (DAYS.test(part)) values.days = Number(part.slice(0, -1));
  else if (WEEKS.test(part)) values.days = 7 * Number(part.slice(0, -1));
  else return false;
  return true;
}

/** A part's quantity: `x8` anywhere after a name word. */
function readQty(part: string, values: RxLineValues, named: boolean): boolean {
  if (!(named && COUNT.test(part))) return false;
  values.qty = Number(part.slice(1));
  return true;
}

/** Read one part into `values`; false when it is part of the name. */
function readPart(part: string, values: RxLineValues, named: boolean): boolean {
  return (
    readDose(part, values) ||
    readWhenWhereDays(part, values) ||
    readQty(part, values, named)
  );
}

/** "x 8", "3 days", "2 weeks" as their short forms, in 0–9 digits, so a spaced one is not read as part of the name. */
function joinShorthand(text: string): string {
  return foldDigits(text)
    .toLowerCase()
    .replace(/\bx\s+(\d+)(?=\s|$)/g, 'x$1')
    .replace(/\b(\d+)\s*days?(?=\s|$)/g, '$1d')
    .replace(/\b(\d+)\s*(?:weeks?|wks?)(?=\s|$)/g, '$1w');
}

/** A bare number: digits alone, or with a decimal part. */
const NUMBER = /^\d+(?:\.\d+)?$/;

/**
 * The count typed after a store medicine's whole name, strength and all — "zifi 200 10": the name
 * already says 200, so the 10 can only be how many. Null for any other number, which is a strength.
 */
function countAfterName(
  words: readonly string[],
  catalog: readonly RxCatalogMedicine[],
): number | null {
  const last = words.at(-1) ?? '';
  const name = words.slice(0, -1);
  if (!(/^\d+$/.test(last) && name.some((word) => NUMBER.test(word)))) return null;
  const isListed = (parts: readonly string[]) => {
    const full = parts.join(' ');
    return catalog.some((medicine) => medicine.name.toLowerCase() === full);
  };
  return isListed(name) && !isListed(words) ? Number(last) : null;
}

/**
 * Read a quick line (H:3864): `0-0-1` taps; od / bd / tds / hs / sos; af / bf
 * / am / pm (and after / before / morning / night); face / scalp / body /
 * hair / underarm; `5d` / `2w`; `x8` once the name has a word. Everything
 * else is the name — a bare number too, whether the store lists the medicine
 * or not: read as a quantity, the strength of "Azithral 500" would become 500
 * tablets (only after a listed name with its strength is it a count,
 * `countAfterName`). Days with a tap dose and no quantity set the quantity: days ×
 * doses a day.
 */
export function parseRxLine(
  text: string,
  catalog: readonly RxCatalogMedicine[] = [],
): ParsedRxLine {
  const words: string[] = [];
  const values: RxLineValues = {};
  for (const part of joinShorthand(text).trim().split(/\s+/).filter(Boolean)) {
    if (!readPart(part, values, words.length > 0)) words.push(part);
  }
  const count = countAfterName(words, catalog);
  if (count !== null) {
    words.pop();
    values.qty ??= count;
  }
  if (values.days && !values.qty && dosesPerDay(values.dose) > 0) {
    values.qty = values.days * dosesPerDay(values.dose);
  }
  return { words, values };
}

/** A medicine as the shared search reads it: its name, its composition as keywords. */
function searchable(medicine: RxCatalogMedicine) {
  return { label: medicine.name, keywords: medicine.composition ?? '', medicine };
}

/**
 * The quick line's matches (H:3790–3792) on the shared search: with words,
 * the medicines every word matches, best first; with none, the catalogue in
 * its order (the clinic's "Often prescribed" has no read — G4). At most eight.
 * A number matches a whole number only: "azithral 50" is not Azithral 500.
 */
export function matchRxMedicines(
  catalog: readonly RxCatalogMedicine[],
  words: readonly string[],
): RxCatalogMedicine[] {
  const numbers = words.filter((word) => NUMBER.test(word));
  const ofStrength = catalog.filter((medicine) => {
    const own: readonly string[] =
      foldDigits(`${medicine.name} ${medicine.composition ?? ''}`).match(
        /\d+(?:\.\d+)?/g,
      ) ?? [];
    return numbers.every((number) => own.includes(number));
  });
  return quickLineMatches(ofStrength.map(searchable), words).map(
    (entry) => entry.medicine,
  );
}

/**
 * The name a line adds "as typed" when the catalogue has no medicine of that
 * name (H:3793): each word capitalised — `null` when there are no words or
 * the name is already listed.
 */
export function typedRxName(
  catalog: readonly RxCatalogMedicine[],
  words: readonly string[],
): string | null {
  return quickLineTypedName(catalog.map(searchable), words);
}

/** Browse's groups (H:3797): everything, Oral, Topical. */
export type RxBrowseGroup = 'all' | MedicineForm;

/**
 * Browse's tiles (H:3797–3798): the group's medicines whose name or
 * composition holds every word of the line, in the catalogue's order.
 */
export function browseRxMedicines(
  catalog: readonly RxCatalogMedicine[],
  group: RxBrowseGroup,
  words: readonly string[],
): RxCatalogMedicine[] {
  return catalog.filter(
    (medicine) =>
      (group === 'all' || medicine.form === group) &&
      quickLineBrowseMatches(searchable(medicine), words),
  );
}
