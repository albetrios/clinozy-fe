import { describe, expect, it } from 'vitest';

import {
  addAllergies,
  allergyChangeOf,
  allergyCreateOf,
  NOT_ASKED_ALLERGIES,
  PATIENT_ALLERGY_LIMITS,
  type PatientAllergies,
  patientAllergiesOf,
  removeAllergy,
} from './patient-allergies.ts';

const listed = (...items: string[]): PatientAllergies => ({ state: 'listed', items });
const NONE_KNOWN: PatientAllergies = { state: 'noneKnown' };

/** A file as read: its list and its "no known allergies" mark (null = the read had none). */
const file = (
  allergies: string[] | null,
  hasNoKnownAllergies: boolean | null = false,
) => ({
  allergies,
  hasNoKnownAllergies,
});

describe('patientAllergiesOf — what a file says about allergies (bug 69)', () => {
  it('reads the list, none known, not asked yet and hidden apart', () => {
    expect(patientAllergiesOf(file(['Penicillin']))).toEqual(listed('Penicillin'));
    expect(patientAllergiesOf(file([], true))).toEqual(NONE_KNOWN);
    expect(patientAllergiesOf(file([]))).toEqual(NOT_ASKED_ALLERGIES);
    expect(patientAllergiesOf(file(null, null))).toEqual({ state: 'hidden' });
  });

  it('reads an old file, and a server without the mark, as not asked yet', () => {
    expect(patientAllergiesOf(file([], null))).toEqual(NOT_ASKED_ALLERGIES);
  });
});

describe('addAllergies and removeAllergy', () => {
  it('adds one, or several split at commas, each trimmed', () => {
    expect(addAllergies(NOT_ASKED_ALLERGIES, ' Sulfa   drugs ')).toEqual({
      allergies: listed('Sulfa drugs'),
      problem: null,
    });
    expect(
      addAllergies(listed('Latex'), 'Penicillin, Aspirin،Iodine、').allergies,
    ).toEqual(listed('Latex', 'Penicillin', 'Aspirin', 'Iodine'));
  });

  it('keeps one of each, whatever the case and spaces, and nothing for blank text', () => {
    const saved = listed('Sulfa drugs');
    expect(addAllergies(saved, 'SULFA DRUGS, sulfadrugs ,').allergies).toBe(saved);
    expect(addAllergies(NOT_ASKED_ALLERGIES, 'Latex, latex').allergies).toEqual(
      listed('Latex'),
    );
    expect(addAllergies(NONE_KNOWN, '  ').allergies).toBe(NONE_KNOWN);
  });

  it('ends "none known" with the first allergy, and never opens a hidden list', () => {
    expect(addAllergies(NONE_KNOWN, 'Latex').allergies).toEqual(listed('Latex'));
    const hidden: PatientAllergies = { state: 'hidden' };
    expect(addAllergies(hidden, 'Latex').allergies).toBe(hidden);
  });

  it('adds nothing past the limits, and says which', () => {
    const { characters, items } = PATIENT_ALLERGY_LIMITS;
    expect(addAllergies(NOT_ASKED_ALLERGIES, 'x'.repeat(characters)).problem).toBeNull();
    expect(
      addAllergies(NOT_ASKED_ALLERGIES, `Latex, ${'x'.repeat(characters + 1)}`),
    ).toEqual({
      allergies: NOT_ASKED_ALLERGIES,
      problem: 'tooLong',
    });
    const full = listed(
      ...Array.from({ length: items }, (_, index) => `Allergy ${index}`),
    );
    expect(addAllergies(full, 'One more')).toEqual({
      allergies: full,
      problem: 'tooMany',
    });
    // One of the list again is no extra one
    expect(addAllergies(full, 'allergy 3').problem).toBeNull();
  });

  it('removes one, and the last one leaves "not asked yet"', () => {
    expect(removeAllergy(listed('Latex', 'Iodine'), 0)).toEqual(listed('Iodine'));
    expect(removeAllergy(listed('Latex'), 0)).toEqual(NOT_ASKED_ALLERGIES);
  });
});

describe('what a save sends', () => {
  it('sends nothing when nothing changed, or the list is hidden', () => {
    expect(allergyChangeOf(file(['Latex']), listed('Latex'))).toBeNull();
    expect(allergyChangeOf(file([], true), NONE_KNOWN)).toBeNull();
    expect(allergyChangeOf(file([]), NOT_ASKED_ALLERGIES)).toBeNull();
    expect(allergyChangeOf(file(null, null), { state: 'hidden' })).toBeNull();
  });

  it('sends the list when it changed; the server ends "none known" by itself', () => {
    expect(allergyChangeOf(file([], true), listed('Latex'))).toEqual({
      allergies: ['Latex'],
    });
    expect(allergyChangeOf(file(['Latex']), NOT_ASKED_ALLERGIES)).toEqual({
      allergies: [],
    });
  });

  it('sends the mark when it was set or taken off', () => {
    expect(allergyChangeOf(file([]), NONE_KNOWN)).toEqual({
      has_no_known_allergies: true,
    });
    expect(allergyChangeOf(file([], true), NOT_ASKED_ALLERGIES)).toEqual({
      has_no_known_allergies: false,
    });
    expect(allergyChangeOf(file(['Latex']), NONE_KNOWN)).toEqual({
      allergies: [],
      has_no_known_allergies: true,
    });
  });

  it('never sends the mark to a server whose read had none', () => {
    expect(allergyChangeOf(file([], null), NONE_KNOWN)).toBeNull();
    expect(allergyChangeOf(file([], null), listed('Latex'))).toEqual({
      allergies: ['Latex'],
    });
  });

  it('says on a new file only what the desk did', () => {
    expect(allergyCreateOf(NOT_ASKED_ALLERGIES)).toEqual({});
    expect(allergyCreateOf({ state: 'hidden' })).toEqual({});
    expect(allergyCreateOf(NONE_KNOWN)).toEqual({ has_no_known_allergies: true });
    expect(allergyCreateOf(listed('Latex'))).toEqual({ allergies: ['Latex'] });
  });
});
