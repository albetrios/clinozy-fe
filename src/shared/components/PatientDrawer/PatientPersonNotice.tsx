import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils.ts';
import { displayId } from '@/shared/api/app/app-display-id.ts';
import { localDateOf } from '@/shared/api/app/app-time.ts';
import type { PersonDetail, SeenPerson } from '@/shared/api/app/patient-person.ts';
import type { PatientFields } from '@/shared/api/app/patients-contracts.ts';
import { APP_KEYS, APP_NS } from '@/shared/app/app.constants.ts';
import { TONE_CLASSES } from '@/shared/app/app-tones.ts';
import { DrawerChips } from '@/shared/components/DrawerField/index.ts';
import {
  PERSON_CARD_KEYS,
  PERSON_CARD_NS,
} from '@/shared/components/PersonCard/person-card.constants.ts';
import { useLocaleFormat } from '@/shared/hooks/useLocaleFormat/index.ts';

import { PATIENT_DRAWER_KEYS, PATIENT_DRAWER_NS } from './patient-drawer.constants.ts';
import { type PatientPersonState, SOMEONE_ELSE } from './use-patient-person.ts';

const K = PATIENT_DRAWER_KEYS;

/** The label of each detail the drawer can ask about: its field's own. */
const DETAIL_LABELS: Readonly<Record<PersonDetail, string>> = {
  address: K.fields.address,
  gender: K.fields.gender,
  birth: K.fields.birthDate,
  referredByName: K.fields.referredBy,
  referralSource: K.fields.referrerType,
};

type DetailValues = Pick<
  PatientFields,
  'address' | 'gender' | 'dateOfBirth' | 'age' | 'referredByName' | 'referralSource'
>;

/** A detail's value in words, as saved or as typed. */
function useDetailText() {
  const { t } = useTranslation(PATIENT_DRAWER_NS);
  const { t: tCard } = useTranslation(PERSON_CARD_NS);
  const { t: tApp } = useTranslation(APP_NS);
  const { formatDate } = useLocaleFormat();
  return (detail: PersonDetail, values: DetailValues): string => {
    switch (detail) {
      case 'gender':
        return values.gender ? tCard(PERSON_CARD_KEYS.gender[values.gender]) : '';
      case 'birth':
        if (values.age !== null) return t(K.fields.age, { age: values.age });
        return values.dateOfBirth
          ? formatDate(
              localDateOf(values.dateOfBirth),
              { day: 'numeric', month: 'short', year: 'numeric' },
              { civilDay: true },
            )
          : '';
      case 'referralSource':
        return values.referralSource
          ? tApp(APP_KEYS.patients.referralSources[values.referralSource])
          : '';
      case 'address':
      case 'referredByName':
        return values[detail] ?? '';
    }
  };
}

/** One question in the notice: its label over its chips. */
function Question({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="font-medium">{label}</span>
      {children}
    </div>
  );
}

/** A person as an answer: their name, and their file's number when they have one. */
function personLabel(person: SeenPerson): string {
  return person.patientNumber === null
    ? person.name
    : `${person.name} · ${displayId.patient(person.patientNumber)}`;
}

/**
 * What the mobile check asks, under the Mobile field and the notice: "Who is this file for?" when
 * another name is typed on a known number — one of the people on it, or someone else — and, for
 * someone the clinic knows, which value to keep for each typed detail that differs from theirs.
 */
export function PatientPersonQuestions({
  state,
  typedName,
  fields,
  onAnswer,
  testId,
}: {
  state: PatientPersonState;
  typedName: string;
  fields: PatientFields;
  /** Any answer: the mobile's "answer first" error goes. */
  onAnswer: () => void;
  testId: string;
}) {
  const { t } = useTranslation(PATIENT_DRAWER_NS);
  const textOf = useDetailText();
  const { known, people, differing, keepsSaved } = state;
  if (people.length === 0 && differing.length === 0 && !keepsSaved) return null;
  return (
    <div
      data-testid={`${testId}-person`}
      className={cn(
        'flex min-w-0 flex-col gap-2 rounded-lg px-2.5 py-2 text-xs',
        TONE_CLASSES.butter.surface,
      )}
    >
      {people.length > 0 ? (
        <Question label={t(K.person.who)}>
          <DrawerChips
            label={t(K.person.who)}
            variant="outline"
            options={[
              ...people.map((person) => ({
                value: person.id,
                label: personLabel(person),
              })),
              {
                value: SOMEONE_ELSE,
                label: t(K.person.someoneElse, { name: typedName }),
              },
            ]}
            value={state.picked}
            onChange={(id) => {
              if (!id) return;
              state.pick(id);
              onAnswer();
            }}
            testId={`${testId}-who`}
          />
        </Question>
      ) : null}
      {known && differing.length > 0 ? (
        <span>{t(K.person.differs, { name: known.name })}</span>
      ) : null}
      {known
        ? differing.map((detail) => (
            <Question key={detail} label={t(DETAIL_LABELS[detail])}>
              <DrawerChips
                label={t(DETAIL_LABELS[detail])}
                variant="outline"
                options={[
                  {
                    value: 'saved' as const,
                    label: t(K.person.saved, {
                      value: textOf(detail, {
                        ...known,
                        age: known.dateOfBirthIsApproximate ? known.age : null,
                      }),
                    }),
                  },
                  {
                    value: 'typed' as const,
                    label: t(K.person.typed, { value: textOf(detail, fields) }),
                  },
                ]}
                value={state.answers[detail] ?? null}
                onChange={(value) => {
                  if (!value) return;
                  state.answer(detail, value);
                  onAnswer();
                }}
                testId={`${testId}-keep-${detail}`}
              />
            </Question>
          ))
        : null}
      {keepsSaved ? <span>{t(K.person.keepsSaved)}</span> : null}
    </div>
  );
}
