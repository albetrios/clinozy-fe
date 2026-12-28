import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  differingDetails,
  type PersonAnswer,
  type PersonAnswers,
  type PersonDetail,
  type SeenPerson,
} from '@/shared/api/app/patient-person.ts';
import type {
  PatientFields,
  PatientPersonInput,
} from '@/shared/api/app/patients-contracts.ts';
import { toAppPhone } from '@/shared/app/app-phone.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useContact } from '@/shared/hooks/useContacts/index.ts';
import { useLead } from '@/shared/hooks/useLeads/index.ts';
import { usePeopleByPhone } from '@/shared/hooks/usePatients/index.ts';

import { PATIENT_DRAWER_KEYS, PATIENT_DRAWER_NS } from './patient-drawer.constants.ts';

/** The answer "someone else on this mobile" to "Who is this file for?". */
export const SOMEONE_ELSE = 'someone-else';

const nameWords = (name: string) => name.trim().toLowerCase().split(/\s+/);

/** Whether one name is the other, or its first words: "Riya" for "Riya Mehta". */
function isShortFor(a: string, b: string): boolean {
  const [short = [], long = []] = [nameWords(a), nameWords(b)].sort(
    (one, other) => one.length - other.length,
  );
  return short.every((word, index) => word === long[index]);
}

/** What the drawer knows about the person on the mobile (or behind the lead), and what it asks. */
export interface PatientPersonState {
  /** "Who is this file for?" — the people it can be; none when there is nothing to ask. */
  people: readonly SeenPerson[];
  /** The one picked, by id, {@link SOMEONE_ELSE}, or null while unanswered. */
  picked: string | null;
  pick: (id: string) => void;
  /** A patient already on the mobile — the picked person, or anyone while none is picked: "Same mobile as …" (Q-P7). */
  patient: { id: string; name: string; seq: number | null } | null;
  /** The picked (or only) person has no file: the new one opens on them. */
  known: SeenPerson | null;
  /** The member may not change a contact: their saved details stay as they are. */
  keepsSaved: boolean;
  /** The typed details that differ from the saved ones, to ask about. */
  differing: readonly PersonDetail[];
  answers: PersonAnswers;
  answer: (detail: PersonDetail, answer: PersonAnswer) => void;
  /** What stops a save: a question without an answer, or the person not read yet; or null. */
  problem: () => string | null;
  /** Who the save is for. */
  input: () => PatientPersonInput;
  /** Look a mobile up (`GET /app/contacts?phone=`), as its field loses focus; the same one again reads it afresh. */
  check: (digits: string) => void;
  /** Read the people again — a save refused because one of them changed. */
  reload: () => void;
}

const asPatient = (person: SeenPerson | undefined) =>
  person?.patientId
    ? { id: person.patientId, name: person.name, seq: person.patientNumber }
    : null;

/** The people the file can be for: the lead's person, then everyone on the typed mobile. */
function usePeople(leadId: string | undefined, phone: string) {
  const [checked, setChecked] = useState<string | null>(null);
  const lead = useLead(leadId);
  const leadPerson = useContact(lead.data?.contactId);
  const lookup = usePeopleByPhone(checked);
  const typed = toAppPhone(phone);
  const onMobile: SeenPerson[] =
    checked !== null && typed === checked ? (lookup.data ?? []) : [];
  const theLead = leadPerson.data;
  const leadIsOnMobile = theLead?.phones.some((entry) => entry.phone === typed);
  return {
    everyone: theLead
      ? [theLead, ...onMobile.filter((person) => person.id !== theLead.id)]
      : onMobile,
    /** Whose household someone else on this mobile joins: a person the number is really on. */
    household: onMobile[0] ?? (leadIsOnMobile ? theLead : undefined),
    /** The lead's person is not read — what was typed about them could be dropped unseen. */
    isLeadUnread: leadId !== undefined && !lead.isError && !theLead,
    /** Read them again after a failed read. */
    retryLead: () => {
      if (leadPerson.isError) void leadPerson.refetch();
    },
    check: (digits: string) => {
      const next = toAppPhone(digits);
      // The same number again (the server refused it as taken): ask once more.
      if (next !== null && next === checked) void lookup.refetch();
      else setChecked(next);
    },
    reload: () => {
      if (checked !== null) void lookup.refetch();
      if (theLead) void leadPerson.refetch();
    },
  };
}

/**
 * Which of the people the typed name means: the one of that name — or the only one it is short
 * for ("Riya" for "Riya Mehta") — or the only one there is while no name is typed. Any other name,
 * and one that two of them share, is a question (`asks`).
 */
function readName(everyone: readonly SeenPerson[], name: string) {
  if (name.trim() === '') {
    return { asks: false, person: everyone.length === 1 ? everyone[0] : undefined };
  }
  const alike = everyone.filter((one) => isShortFor(one.name, name));
  const exact = alike.filter(
    (one) => nameWords(one.name).length === nameWords(name).length,
  );
  const fitting = exact.length > 0 ? exact : alike;
  const person = fitting.length === 1 ? fitting[0] : undefined;
  return { asks: everyone.length > 0 && !person, person };
}

/** A file on a known person — with what was typed about them, unless the member may not save it. */
const knownInput = (
  seen: SeenPerson,
  answers: PersonAnswers | null,
): PatientPersonInput =>
  answers ? { contactId: seen.id, known: { seen, answers } } : { contactId: seen.id };

/** The person when they have no file yet, and which typed details differ from theirs. */
function readKnown(
  person: SeenPerson | undefined,
  fields: PatientFields,
  maySave: boolean,
) {
  if (!person || person.patientId) return { known: null, about: '', differing: [] };
  return {
    known: person,
    about: `${person.id}|${person.updatedAt}`,
    differing: maySave ? differingDetails(person, fields) : [],
  };
}

/** An edit asks nothing: it warns of another patient on the number, and that is all. */
function editState(
  { everyone, check, reload }: ReturnType<typeof usePeople>,
  editingId: string,
): PatientPersonState {
  const other = everyone.find((one) => one.patientId && one.patientId !== editingId);
  return {
    people: [],
    picked: null,
    pick: () => undefined,
    patient: asPatient(other),
    known: null,
    keepsSaved: false,
    differing: [],
    answers: {},
    answer: () => undefined,
    problem: () => null,
    input: () => 'new',
    check,
    reload,
  };
}

/**
 * Who a patient drawer's file is for (Q-P7). A mobile that loses focus as a valid ten digits is
 * looked up; New patient from a lead starts from the lead's person. Someone of the same name — or
 * the only one, while no name is typed — is the person; any other name asks, since a number may
 * belong to a whole household: one of them, or someone else, who joins the household. For someone
 * known without a file, each typed detail that differs from theirs is asked about too, so a save
 * never drops nor overwrites one unseen. An edit only warns of another patient on the number.
 */
export function usePatientPerson({
  leadId,
  editingId,
  name,
  phone,
  fields,
}: {
  leadId: string | undefined;
  /** The patient an edit is for; null on a create. */
  editingId: string | null;
  /** The name as typed, First and Last. */
  name: string;
  /** The mobile's digits as typed. */
  phone: string;
  /** The fields the form saves, as it stands. */
  fields: PatientFields;
}): PatientPersonState {
  const { t } = useTranslation(PATIENT_DRAWER_NS);
  const access = useAppAccess();
  const people = usePeople(leadId, phone);
  const [choice, setChoice] = useState<{ among: string; id: string } | null>(null);
  const [answered, setAnswered] = useState<{ about: string; answers: PersonAnswers }>({
    about: '',
    answers: {},
  });
  if (editingId !== null) return editState(people, editingId);

  const { everyone, household } = people;
  const { asks, person: named } = readName(everyone, name);
  // An answer stands for the people and the name it was given for: another name asks again.
  const among = `${everyone.map((one) => one.id).join()}|${name.trim().toLowerCase()}`;
  const picked = asks && choice?.among === among ? choice.id : null;
  const person = named ?? everyone.find((one) => one.id === picked);

  const patientOnMobile = asks ? everyone.find((one) => one.patientId) : undefined;

  const maySave = !access.isResolved || access.canCode('contact:update');
  const { known, about, differing } = readKnown(person, fields, maySave);
  const answers = answered.about === about ? answered.answers : {};
  const isOpen = (asks && picked === null) || differing.some((one) => !answers[one]);

  return {
    people: asks ? everyone : [],
    picked,
    pick: (id) => setChoice({ among, id }),
    patient: asPatient(picked === null ? (person ?? patientOnMobile) : person),
    known,
    keepsSaved: known !== null && !maySave,
    differing,
    answers,
    answer: (detail, value) =>
      setAnswered({ about, answers: { ...answers, [detail]: value } }),
    problem: () => {
      if (people.isLeadUnread) {
        people.retryLead();
        return t(PATIENT_DRAWER_KEYS.person.reading);
      }
      return isOpen ? t(PATIENT_DRAWER_KEYS.person.unanswered) : null;
    },
    input: () => {
      if (picked === SOMEONE_ELSE) {
        return household ? { householdOf: household.id } : 'new';
      }
      if (known) return knownInput(known, maySave ? answers : null);
      // A patient already: the server says so (`409 contact_is_patient`), never a second person.
      return person ? { contactId: person.id } : 'new';
    },
    check: people.check,
    reload: people.reload,
  };
}
