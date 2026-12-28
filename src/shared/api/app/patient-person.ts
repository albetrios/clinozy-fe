import { appToday, civilYearsBetween } from './app-time.ts';
import type {
  ApiContactChange,
  Contact,
  ContactProfile,
  ContactSummary,
} from './contacts-contracts.ts';
import type { PatientFields } from './patients-contracts.ts';

/*
 * A new patient on someone the clinic already knows (a lead's person, a number already in the
 * contacts): what the desk typed about them joins what their contact holds. An empty detail is
 * filled; one that differs is asked about, and the answer decides; nothing typed is dropped
 * unseen. The name stays the contact's — another name is another person — but a missing last name
 * is filled.
 */

/** The details a contact and the patient drawer both hold, in the drawer's order. */
const PERSON_DETAILS = [
  'address',
  'gender',
  'birth',
  'referredByName',
  'referralSource',
] as const;

/** One of {@link PERSON_DETAILS}. */
export type PersonDetail = (typeof PERSON_DETAILS)[number];

/** Which value the desk picked for a detail that differs: the one saved, or the one typed. */
export type PersonAnswer = 'saved' | 'typed';

/** The answers so far. */
export type PersonAnswers = Partial<Record<PersonDetail, PersonAnswer>>;

/** The person as the drawer read them — a list row is enough. */
export type SeenPerson = ContactSummary & ContactProfile;

/** The person a new file opens on: as seen, and what was answered about them. */
export interface KnownPerson {
  seen: SeenPerson;
  answers: PersonAnswers;
}

/** How a typed detail stands to the saved one. */
type DetailState = 'untyped' | 'same' | 'fills' | 'differs';

const plain = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();

function textState(saved: string | null, typed: string | null): DetailState {
  if (!typed) return 'untyped';
  if (!saved) return 'fills';
  return plain(saved) === plain(typed) ? 'same' : 'differs';
}

/** A birth: a typed age against the saved whole years; a real date also refines a saved age. */
function birthState(saved: SeenPerson, fields: PatientFields): DetailState {
  if (fields.age === null && !fields.dateOfBirth) return 'untyped';
  if (!saved.dateOfBirth) return 'fills';
  if (fields.age !== null) return saved.age === fields.age ? 'same' : 'differs';
  if (saved.dateOfBirthIsApproximate) {
    const age = civilYearsBetween(fields.dateOfBirth ?? '', appToday());
    return age === saved.age ? 'fills' : 'differs';
  }
  return saved.dateOfBirth === fields.dateOfBirth ? 'same' : 'differs';
}

function stateOf(
  detail: PersonDetail,
  saved: SeenPerson,
  fields: PatientFields,
): DetailState {
  return detail === 'birth'
    ? birthState(saved, fields)
    : textState(saved[detail], fields[detail]);
}

/** The typed details that differ from the saved ones — what the drawer asks about. */
export function differingDetails(
  saved: SeenPerson,
  fields: PatientFields,
): PersonDetail[] {
  return PERSON_DETAILS.filter((detail) => stateOf(detail, saved, fields) === 'differs');
}

/** The typed details that go to the contact: those it had empty, and those answered "typed". */
function chosenDetails({ seen, answers }: KnownPerson, fields: PatientFields) {
  return PERSON_DETAILS.filter((detail) => {
    const state = stateOf(detail, seen, fields);
    return state === 'fills' || (state === 'differs' && answers[detail] === 'typed');
  });
}

/** A chosen detail as the contact route takes it. */
function detailBody(detail: PersonDetail, fields: PatientFields): ApiContactChange {
  switch (detail) {
    case 'address':
      return { address: fields.address };
    case 'gender':
      return { gender: fields.gender };
    case 'birth':
      return fields.age === null
        ? { date_of_birth: fields.dateOfBirth }
        : { age: fields.age };
    case 'referredByName':
      return { referred_by_name: fields.referredByName };
    case 'referralSource':
      return {
        referral_source: fields.referralSource,
        // The referring contact stands only with the source "patient" (server rule CT13).
        ...(fields.referralSource !== 'patient' && { referred_by_contact_id: null }),
      };
  }
}

/** The contact's numbers with the typed ones they lack: a new mobile first, a second one last. */
function phonesWith(contact: Contact, fields: PatientFields) {
  const has = (phone: string) => contact.phones.some((entry) => entry.phone === phone);
  const second = fields.phone2;
  const addsSecond = second !== null && second !== fields.phone && !has(second);
  const addsFirst = !has(fields.phone);
  if (!(addsFirst || addsSecond)) return null;
  const kept = contact.phones.map((entry) => ({
    phone: entry.phone,
    is_primary: entry.isPrimary && !addsFirst,
    is_on_whatsapp: entry.isOnWhatsapp,
  }));
  const added = (phone: string, isPrimary: boolean) => ({
    phone,
    is_primary: isPrimary,
    is_on_whatsapp: true,
  });
  return [
    ...(addsFirst ? [added(fields.phone, true)] : []),
    ...kept,
    ...(addsSecond ? [added(second, false)] : []),
  ];
}

/**
 * What a new file writes on its known person — null when their contact, as it stands now, holds
 * it all already.
 */
export function knownPersonChange(
  person: KnownPerson,
  contact: Contact,
  fields: PatientFields,
): ApiContactChange | null {
  const phones = phonesWith(contact, fields);
  const isLastNameNew =
    !contact.lastName &&
    fields.lastName !== null &&
    plain(contact.firstName) === plain(fields.firstName);
  const change: ApiContactChange = {
    ...(isLastNameNew && { last_name: fields.lastName }),
    ...(phones && { phones }),
    ...(fields.consents.includes('marketing') &&
      !contact.hasMarketingConsent && { has_marketing_consent: true }),
  };
  for (const detail of chosenDetails(person, fields)) {
    if (stateOf(detail, contact, fields) !== 'same') {
      Object.assign(change, detailBody(detail, fields));
    }
  }
  return Object.keys(change).length > 0 ? change : null;
}

/** A change to a known person that was sent and may have been written before the line dropped. */
export interface SentPersonChange {
  person: KnownPerson;
  fields: PatientFields;
}

/**
 * Whether a contact that changed since it was seen holds just what an earlier try of this save
 * sent — our own half — and not a colleague's change.
 */
export function holdsSentChange(
  person: KnownPerson,
  contact: Contact,
  sent: readonly SentPersonChange[],
): boolean {
  return sent.some(
    (earlier) =>
      earlier.person.seen.updatedAt === person.seen.updatedAt &&
      knownPersonChange(earlier.person, contact, earlier.fields) === null,
  );
}
