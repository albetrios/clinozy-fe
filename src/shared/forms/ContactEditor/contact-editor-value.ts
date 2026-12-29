import {
  type Contact,
  CONTACT_PREFERENCE_TAG_PATTERN,
  CONTACT_PREFERENCE_TAGS,
  CONTACT_PREFERENCE_TAGS_MAX,
  CONTACT_REACH_MAX,
  type ContactChannel,
  type ContactFields,
  type ContactPreferenceTag,
} from '@/shared/api/app/contacts-contracts.ts';
import { toAppPhone } from '@/shared/app/app-phone.ts';
import {
  APP_PHONE_PREFIX,
  type AppPhoneProblem,
  appPhoneProblem,
} from '@/shared/app/app-phone-field.ts';

/** One number as the editor holds it: its digits as typed, and whether they are on WhatsApp on it. */
export interface ContactEditorPhone {
  /** At most ten digits (`98250 11241` is shown, `9825011241` kept). */
  digits: string;
  whatsapp: boolean;
  /**
   * The number as saved (E.164), on every row that came from the contact. It stands while the row
   * still shows it, a landline the field could not type too ({@link contactNumberOf}); emptied, the
   * row asks before the number goes. A row added here has none.
   */
  stored?: string;
}

/** One Instagram handle as the editor holds it. */
export interface ContactEditorHandle {
  /** As typed ("@rhea"); an empty one is still being typed. */
  handle: string;
  /** The handle as saved, on every row that came from the contact; a row added here has none. */
  stored?: string;
}

/**
 * What the contact editor edits (`leads.md:92–107`) — the contact's own fields on clinozy-be:
 * the first and last name (Q17), every number with the primary first, the Instagram handles,
 * the default channel and the preference tags.
 */
export interface ContactEditorValue {
  firstName: string;
  /** Empty when they gave none. */
  lastName: string;
  /** Never empty: the primary first. */
  phones: ContactEditorPhone[];
  instagram: ContactEditorHandle[];
  defaultChannel: ContactChannel;
  /** Preference tags — a preset's (`no_calls`) or a custom one (`prefers_saturdays`). */
  preferences: string[];
}

/** A name's longest form — first or last (the API's 60). */
export const CONTACT_NAME_MAX = 60;

/** A handle's longest form (`leads.md:99`). */
export const CONTACT_HANDLE_MAX = 30;

/** A custom preference's shortest and longest form, typed (`leads.md:101`). */
const CONTACT_PREFERENCE_MIN = 2;
const CONTACT_PREFERENCE_MAX = 40;

export { CONTACT_REACH_MAX };

/** The preset preferences in the chips' order, as the API stores them. */
export const CONTACT_PREFERENCE_PRESETS = CONTACT_PREFERENCE_TAGS;

/** One preset preference. */
export type ContactPreferencePreset = ContactPreferenceTag;

/** Whether a tag is one of the presets (then it is shown translated). */
export function isPresetPreference(value: string): value is ContactPreferencePreset {
  return (CONTACT_PREFERENCE_PRESETS as readonly string[]).includes(value);
}

/** A custom tag as the chip shows it: `prefers_saturdays` → "prefers saturdays". */
export function customPreferenceLabel(tag: string): string {
  return tag.replaceAll('_', ' ');
}

/** A stored E.164 mobile as the field's ten digits. */
function digitsOf(phone: string | null | undefined): string {
  return (phone ?? '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
}

/** A typed full name as first and last: the first word, then the rest. */
function splitPersonName(name: string): { firstName: string; lastName: string } {
  const [firstName = '', ...rest] = name.trim().split(/\s+/);
  return { firstName, lastName: rest.join(' ') };
}

/**
 * A full name typed in one field over a contact's first and last names (the booking form's inline
 * edit). The first name keeps its words where the typed name still shows them: it begins with the
 * first name ("Mary Ann" Patel), ends with the last one, or has as many words as before; any other
 * name is its first word, then the rest.
 */
export function splitTypedName(
  typed: string,
  saved: { firstName: string; lastName: string },
): { firstName: string; lastName: string } {
  const wordsOf = (name: string) => name.trim().split(/\s+/).filter(Boolean);
  const words = wordsOf(typed);
  const first = wordsOf(saved.firstName);
  const last = wordsOf(saved.lastName);
  const same = (a: readonly string[], b: readonly string[]) =>
    a.join(' ') === b.join(' ');
  const keepsLast =
    last.length > 0 &&
    words.length > last.length &&
    same(words.slice(-last.length), last);
  let firstCount = 1;
  if (same(words.slice(0, first.length), first)) firstCount = first.length;
  else if (keepsLast) firstCount = words.length - last.length;
  else if (words.length === first.length + last.length) firstCount = first.length;
  return {
    firstName: words.slice(0, firstCount).join(' '),
    lastName: words.slice(firstCount).join(' '),
  };
}

/** A blank contact — "New contact" in New lead; a prefilled name or mobile when known. */
export function emptyContactValue(
  name = '',
  phone: string | null = null,
): ContactEditorValue {
  return {
    ...splitPersonName(name),
    phones: [{ digits: digitsOf(phone), whatsapp: true }],
    instagram: [],
    defaultChannel: 'whatsapp',
    preferences: [],
  };
}

/** The editor's start from a contact read with every number. */
export function contactValueOf(contact: Contact): ContactEditorValue {
  const primaryFirst = [...contact.phones].sort(
    (a, b) => Number(b.isPrimary) - Number(a.isPrimary),
  );
  return {
    firstName: contact.firstName,
    lastName: contact.lastName ?? '',
    phones: primaryFirst.map((entry) => ({
      digits: digitsOf(entry.phone),
      whatsapp: entry.isOnWhatsapp,
      stored: entry.phone,
    })),
    instagram: contact.instagramHandles.map((handle) => ({ handle, stored: handle })),
    defaultChannel: contact.defaultChannel,
    preferences: [...contact.preferenceTags],
  };
}

/** The name the band and the toasts show: "Riya Shah". */
export function contactValueName(value: ContactEditorValue): string {
  return [value.firstName.trim(), value.lastName.trim()].filter(Boolean).join(' ');
}

/** The numbers with row `index` moved first — it becomes the primary. */
export function withPrimaryPhone(
  phones: readonly ContactEditorPhone[],
  index: number,
): ContactEditorPhone[] {
  const picked = phones[index];
  if (!picked || index === 0) return [...phones];
  return [picked, ...phones.filter((_, at) => at !== index)];
}

/** Why typed words are no preference: a sign the tag cannot hold, their length, or no room left. */
export type CustomPreferenceProblem = 'characters' | 'length' | 'max';

/** The limits a refusal names: how many preferences, else how long one may be. */
export const preferenceLimits = (problem: CustomPreferenceProblem) => ({
  min: CONTACT_PREFERENCE_MIN,
  max: problem === 'max' ? CONTACT_PREFERENCE_TAGS_MAX : CONTACT_PREFERENCE_MAX,
});

/** What a preference is typed in: English letters, numbers and spaces. */
const PREFERENCE_WORDS = /^[A-Za-z0-9 ]+$/;

/** The one ready-made choice whose English words are not its tag's own ("After 6 pm"). */
const PRESET_BY_WORDS: Readonly<Record<string, ContactPreferencePreset>> = {
  after_6_pm: 'after_six_pm',
};

/**
 * The preferences after "+ Custom" (`leads.md:101`; bug 15): the typed words whole, as a tag —
 * lowercase, `_` between words — or the list as it was and why they are refused; nothing typed is
 * ever cut or left out. Words that name a ready-made choice, in English or as `presetLabels` shows
 * it, select that one; a preference already there is not added again.
 */
export function withCustomPreference({
  preferences,
  typed,
  presetLabels,
}: {
  preferences: readonly string[];
  typed: string;
  presetLabels: Partial<Record<ContactPreferencePreset, string>>;
}): { preferences: string[]; problem: CustomPreferenceProblem | null } {
  const kept = [...preferences];
  const refused = (problem: CustomPreferenceProblem) => ({ preferences: kept, problem });
  const words = typed.trim().replace(/\s+/g, ' ').toLowerCase();
  if (words === '') return { preferences: kept, problem: null };
  let tag: string | undefined = CONTACT_PREFERENCE_PRESETS.find(
    (preset) => presetLabels[preset]?.toLowerCase() === words,
  );
  if (!tag) {
    if (!PREFERENCE_WORDS.test(words)) return refused('characters');
    const typedTag = words.replaceAll(' ', '_');
    if (!CONTACT_PREFERENCE_TAG_PATTERN.test(typedTag)) return refused('length');
    tag = PRESET_BY_WORDS[typedTag] ?? typedTag;
  }
  if (kept.includes(tag)) return { preferences: kept, problem: null };
  if (kept.length >= CONTACT_PREFERENCE_TAGS_MAX) return refused('max');
  return { preferences: [...kept, tag], problem: null };
}

/**
 * A row's number as the API stores it (E.164): the saved one while the row still shows it — a
 * landline stays as it is — else the typed 10-digit mobile; `null` until it is one.
 */
export function contactNumberOf(row: ContactEditorPhone): string | null {
  if (row.stored !== undefined && row.digits === digitsOf(row.stored)) return row.stored;
  return toAppPhone(row.digits);
}

/** The primary number as the API stores it — `null` until it is one ({@link contactNumberOf}). */
export function primaryPhoneOf(value: ContactEditorValue): string | null {
  const [primary] = value.phones;
  return primary ? contactNumberOf(primary) : null;
}

/**
 * What is wrong with a number's row: no main number, a saved number's row emptied, or digits that
 * are no full mobile.
 */
export type ContactPhoneProblem = 'needed' | 'emptied' | AppPhoneProblem;

/** What a contact cannot be saved with — every rule the editor checks at once. */
export interface ContactProblems {
  /** The first name is missing. */
  firstName: boolean;
  /** Each number's own problem, row by row; `null` for a good or an ignored empty one. */
  phones: (ContactPhoneProblem | null)[];
  /** Each handle's row: a saved one that was emptied. */
  handles: boolean[];
  tooManyPhones: boolean;
  tooManyHandles: boolean;
  tooManyPreferences: boolean;
}

/** How many rows of a list are filled in. */
const filledCount = (rows: readonly string[]): number =>
  rows.filter((row) => row.trim() !== '').length;

/** One row's problem; only an empty row that was added here is ignored. */
function phoneProblemOf(
  row: ContactEditorPhone,
  isPrimary: boolean,
): ContactPhoneProblem | null {
  if (row.digits === '') {
    if (isPrimary) return 'needed';
    return row.stored === undefined ? null : 'emptied';
  }
  return contactNumberOf(row) === null ? appPhoneProblem(row.digits) : null;
}

/**
 * Why a contact cannot be saved yet, or `null`. A number is never left out to make the rest fit:
 * every filled row must be a full mobile (or the saved number, untouched), an emptied main number
 * is asked for — another never takes its place unasked — a saved number or handle goes only by its
 * ×, and a list past its most is said.
 */
export function contactProblemsOf(value: ContactEditorValue): ContactProblems | null {
  const problems: ContactProblems = {
    firstName: value.firstName.trim() === '',
    phones: value.phones.map((row, index) => phoneProblemOf(row, index === 0)),
    handles: value.instagram.map(
      (row) => row.stored !== undefined && row.handle.trim() === '',
    ),
    tooManyPhones: filledCount(value.phones.map((row) => row.digits)) > CONTACT_REACH_MAX,
    tooManyHandles:
      filledCount(value.instagram.map((row) => row.handle)) > CONTACT_REACH_MAX,
    tooManyPreferences: value.preferences.length > CONTACT_PREFERENCE_TAGS_MAX,
  };
  const { phones, handles, ...rest } = problems;
  const clean = ![...phones, ...handles, ...Object.values(rest)].some(Boolean);
  return clean ? null : problems;
}

/** The numbers and handles beyond the primary — the contact card's " · +N more". */
export function extraReachCount(value: ContactEditorValue): number {
  const phones = value.phones.filter((entry) => entry.digits).length;
  const handles = value.instagram.filter((row) => row.handle.trim()).length;
  return Math.max(0, phones - 1) + handles;
}

/**
 * What the editor writes: the trimmed names, the filled numbers (the primary first), the handles
 * that were typed, the channel and the tags. Nothing is left out or cut short here —
 * {@link contactProblemsOf} stops those first, and a number that slipped past it goes as typed,
 * for the server to refuse.
 */
export function contactFieldsOf(value: ContactEditorValue): ContactFields {
  const lastName = value.lastName.trim();
  return {
    firstName: value.firstName.trim(),
    lastName: lastName === '' ? null : lastName,
    phones: value.phones
      .filter((row) => row.digits !== '')
      .map((row) => ({
        phone: contactNumberOf(row) ?? `${APP_PHONE_PREFIX}${row.digits}`,
        isOnWhatsapp: row.whatsapp,
      })),
    instagramHandles: value.instagram.map((row) => row.handle.trim()).filter(Boolean),
    defaultChannel: value.defaultChannel,
    preferenceTags: [...value.preferences],
  };
}
