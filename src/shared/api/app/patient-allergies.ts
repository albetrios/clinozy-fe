import type { ApiPatientChange } from './patients-contracts.ts';

/*
 * A patient's allergies as every screen reads and writes them (bug 69). An empty list alone cannot
 * say whether anybody asked, and a doctor acts on the difference, so the file also keeps the mark
 * "no known allergies" (`has_no_known_allergies`), which never stands beside an allergy.
 */

/** The server's bounds: how many allergies a file holds, and how long one may be. */
export const PATIENT_ALLERGY_LIMITS = { items: 30, characters: 120 } as const;

/**
 * What a file says about allergies: the list; none, because somebody asked (`noneKnown`); nobody
 * asked yet (`notAsked`); or not for this member to see (`hidden`) — never the same as none.
 */
export type PatientAllergies =
  | { state: 'listed'; items: readonly string[] }
  | { state: 'noneKnown' }
  | { state: 'notAsked' }
  | { state: 'hidden' };

/** A file nobody asked about yet — where a new one starts. */
export const NOT_ASKED_ALLERGIES: PatientAllergies = { state: 'notAsked' };

/** The two fields a patient record keeps them in. */
export interface SavedAllergies {
  /** Null when the member may not see them. */
  allergies: readonly string[] | null;
  /** Null when hidden, or when the server's answer had no such field. */
  hasNoKnownAllergies: boolean | null;
}

const stateOfItems = (items: readonly string[]): PatientAllergies =>
  items.length > 0 ? { state: 'listed', items } : NOT_ASKED_ALLERGIES;

/** What a saved file says about allergies. */
export function patientAllergiesOf(saved: SavedAllergies): PatientAllergies {
  if (saved.allergies === null) return { state: 'hidden' };
  if (saved.allergies.length === 0 && saved.hasNoKnownAllergies) {
    return { state: 'noneKnown' };
  }
  return stateOfItems(saved.allergies);
}

/** What a member needs one of to see a patient's medical details (clinozy-be D83 (3)). */
const MEDICAL_DETAIL_READ_CODES = [
  'patient:clinical_record:read',
  'patient:update',
  'patient_prescription:read',
];

/**
 * Whether the codes in force — a View-as preview's too, whose reads are the previewer's — see a
 * patient's medical details: the allergies, and how they feel (PF26).
 */
export function readsMedicalDetails(access: {
  canCode: (code: string) => boolean;
}): boolean {
  return MEDICAL_DETAIL_READ_CODES.some((code) => access.canCode(code));
}

/** The allergies by name; none when nothing is listed. */
export const allergyItemsOf = (allergies: PatientAllergies): readonly string[] =>
  allergies.state === 'listed' ? allergies.items : [];

/** Where one typed allergy ends and the next begins: a comma or a semicolon in any script, a new line. */
export const ALLERGY_BREAK = /[,;،؛，；、\n]/u;

/** An allergy as it is compared: its case and spaces ignored. */
const sameAs = (name: string) =>
  name.normalize('NFKC').toLowerCase().replace(/\s+/gu, '');

/** The allergies of `names` that `items` does not hold yet, each once. */
export function newAllergies(
  items: readonly string[],
  names: readonly string[],
): string[] {
  const known = new Set(items.map(sameAs));
  return names.filter((name) => {
    const key = sameAs(name);
    if (key === '' || known.has(key)) return false;
    known.add(key);
    return true;
  });
}

/** Why typed allergies cannot be added. */
export type AllergyProblem = 'tooLong' | 'tooMany';

/**
 * Typed text as allergies on the list: one, or several split at {@link ALLERGY_BREAK}; one that is
 * there already is not added again, and the first ends "none known". Past a limit nothing is added
 * and `problem` says why.
 */
export function addAllergies(
  allergies: PatientAllergies,
  text: string,
): { allergies: PatientAllergies; problem: AllergyProblem | null } {
  const items = allergyItemsOf(allergies);
  const names = text
    .split(ALLERGY_BREAK)
    .map((name) => name.trim().replace(/\s+/gu, ' '));
  const added = newAllergies(items, names);
  if (allergies.state === 'hidden' || added.length === 0) {
    return { allergies, problem: null };
  }
  if (added.some((name) => name.length > PATIENT_ALLERGY_LIMITS.characters)) {
    return { allergies, problem: 'tooLong' };
  }
  if (items.length + added.length > PATIENT_ALLERGY_LIMITS.items) {
    return { allergies, problem: 'tooMany' };
  }
  return { allergies: { state: 'listed', items: [...items, ...added] }, problem: null };
}

/** The list without the allergy at `index`; without its last one nobody has said "none". */
export const removeAllergy = (
  allergies: PatientAllergies,
  index: number,
): PatientAllergies =>
  stateOfItems(allergyItemsOf(allergies).filter((_, place) => place !== index));

type AllergyBody = Pick<ApiPatientChange, 'allergies' | 'has_no_known_allergies'>;

/** What a new file sends: only what the desk said. */
export function allergyCreateOf(allergies: PatientAllergies): AllergyBody {
  if (allergies.state === 'listed') return { allergies: [...allergies.items] };
  return allergies.state === 'noneKnown' ? { has_no_known_allergies: true } : {};
}

/**
 * What an edit sends of the allergies — null when nothing of them changed, or they are hidden, so
 * saving another field never touches them. An allergy ends "none known" on the server by itself,
 * and the mark goes only to a server whose read carried it.
 */
export function allergyChangeOf(
  saved: SavedAllergies,
  next: PatientAllergies,
): AllergyBody | null {
  const before = patientAllergiesOf(saved);
  if (before.state === 'hidden' || next.state === 'hidden') return null;
  const items = allergyItemsOf(next);
  const isListChanged = JSON.stringify(items) !== JSON.stringify(allergyItemsOf(before));
  const isMarkChanged =
    saved.hasNoKnownAllergies !== null &&
    next.state !== 'listed' &&
    (next.state === 'noneKnown') !== (before.state === 'noneKnown');
  if (!isListChanged && !isMarkChanged) return null;
  return {
    ...(isListChanged && { allergies: [...items] }),
    ...(isMarkChanged && { has_no_known_allergies: next.state === 'noneKnown' }),
  };
}
