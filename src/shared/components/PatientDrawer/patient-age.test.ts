import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  editChangeOf,
  patientChangeOf,
  patientCreateBodyOf,
} from '@/shared/api/app/patients-contracts.ts';
import { TEST_BRANCH_ID } from '@/tests/utils/appointment-doubles.ts';
import { patientRecord } from '@/tests/utils/patient-doubles.ts';

import {
  birthModeSwitch,
  emptyPatientForm,
  isInvalidPatientAge,
  isPatientFormChanged,
  patientFormOf,
  type PatientFormValues,
  patientInputOf,
  pickedBirthDate,
} from './patient-form.ts';

const context = { defaultBranchId: TEST_BRANCH_ID };

/**
 * A person registered by age (feat-approximate-age FE1, FE2, F-1 – F-3): the drawer's Age mode
 * saves `age` and never a birth date with it, an approximate person reopens in Age mode, and an
 * edit leaves an unchanged approximate birth alone so it never drifts with the day of the edit.
 */
describe('the patient form — age instead of a birth date', () => {
  it('saves a typed age as `age` only, and a picked date as `date_of_birth` only', () => {
    const byAge = patientInputOf(
      {
        ...emptyPatientForm({ name: 'Asha Patel', phone: '9825000001' }),
        birthMode: 'age',
        age: '34',
      },
      context,
    );
    expect(byAge).toMatchObject({ age: 34, dateOfBirth: null });
    const created = patientCreateBodyOf(byAge, 'new');
    expect(created).toMatchObject({ contact: { age: 34 } });
    expect(created).not.toHaveProperty('contact.date_of_birth');

    const byDate = patientInputOf(
      {
        ...emptyPatientForm({ name: 'Bina Shah', phone: '9825000002' }),
        dateOfBirth: '1986-05-01',
        age: '40',
      },
      context,
    );
    expect(byDate).toMatchObject({ age: null, dateOfBirth: '1986-05-01' });
    const body = patientCreateBodyOf(byDate, 'new');
    expect(body).toMatchObject({ contact: { date_of_birth: '1986-05-01' } });
    expect(body).not.toHaveProperty('contact.age');
  });

  it('clears the birth when the Age mode is left empty', () => {
    const input = patientInputOf(
      { ...emptyPatientForm(), birthMode: 'age', age: ' ' },
      context,
    );
    expect(input).toMatchObject({ age: null, dateOfBirth: null });
  });

  it('refuses an age that is not a whole number from 0 to 120 — unless a picked date saves', () => {
    const form = emptyPatientForm();
    for (const age of ['0', '34', '120', '']) {
      expect(isInvalidPatientAge({ ...form, birthMode: 'age', age }), age).toBe(false);
    }
    for (const age of ['121', '3.5', '-1', 'abc']) {
      expect(isInvalidPatientAge({ ...form, birthMode: 'age', age }), age).toBe(true);
      // Behind the Birth date chip it still saves, unless a date is picked
      const behind = { ...form, birthMode: 'date' as const, age };
      expect(isInvalidPatientAge(behind), age).toBe(true);
      expect(isInvalidPatientAge({ ...behind, dateOfBirth: '1986-05-01' })).toBe(false);
    }
  });

  it('reopens an approximate person in Age mode with their age, a real date in Birth date mode', () => {
    const approximate = patientRecord({
      dateOfBirth: '1992-10-31',
      dateOfBirthIsApproximate: true,
      age: 34,
    });
    expect(patientFormOf(approximate)).toMatchObject({
      birthMode: 'age',
      age: '34',
      dateOfBirth: null,
    });
    expect(patientFormOf(patientRecord())).toMatchObject({
      birthMode: 'date',
      dateOfBirth: '1995-10-27',
    });
  });

  it('leaves an unchanged approximate birth out of an edit, and sends a changed one', () => {
    const record = patientRecord({
      dateOfBirth: '1992-10-31',
      dateOfBirthIsApproximate: true,
      age: 34,
    });
    const renamed = patientChangeOf(
      record,
      patientInputOf({ ...patientFormOf(record), firstName: 'Ashaben' }, context),
    );
    expect(renamed.person).toMatchObject({ first_name: 'Ashaben' });
    expect(renamed.person).not.toHaveProperty('age');
    expect(renamed.person).not.toHaveProperty('date_of_birth');

    const older = patientChangeOf(
      record,
      patientInputOf({ ...patientFormOf(record), age: '35' }, context),
    );
    expect(older.person).toMatchObject({ age: 35 });
    expect(older.person).not.toHaveProperty('date_of_birth');

    // Picking the same date makes it a real one
    const real = patientChangeOf(
      record,
      patientInputOf(
        { ...patientFormOf(record), birthMode: 'date', dateOfBirth: '1992-10-31' },
        context,
      ),
    );
    expect(real.person).toMatchObject({ date_of_birth: '1992-10-31' });
    expect(real.person).not.toHaveProperty('age');
  });
});

/**
 * Bug 63: the Birth date · Age chips only switch what is shown. The other box is filled from the
 * birth as it stands, and a box nobody changed changes nothing.
 */
describe('the patient form — switching between Birth date and Age', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 30 December 2026, 10:00 at the clinic
    vi.setSystemTime(new Date('2026-12-30T04:30:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const kavita = patientRecord({
    firstName: 'Kavita',
    dateOfBirth: '1988-03-12',
    age: 38,
  });
  const lata = patientRecord({
    firstName: 'Lata',
    dateOfBirth: '1985-12-30',
    dateOfBirthIsApproximate: true,
    age: 41,
  });
  const press = (values: PatientFormValues, mode: 'date' | 'age') => ({
    ...values,
    ...birthModeSwitch(values, mode),
  });
  const changeOf = (record: typeof kavita, values: PatientFormValues) =>
    patientChangeOf(record, patientInputOf(values, context)).person;

  it('fills the age of a real birth date, and changes nothing while it is untouched', () => {
    const switched = press(patientFormOf(kavita), 'age');
    expect(switched).toMatchObject({ birthMode: 'age', age: '38' });
    expect(changeOf(kavita, switched)).toBeNull();
    expect(isPatientFormChanged(switched, patientFormOf(kavita))).toBe(false);

    const moved = changeOf(kavita, { ...switched, address: '14, Ring Road, Surat' });
    expect(moved).toMatchObject({ address: '14, Ring Road, Surat' });
    expect(moved).not.toHaveProperty('date_of_birth');
    expect(moved).not.toHaveProperty('age');
  });

  it('saves another typed age, takes the same number as no change, and clears an emptied box', () => {
    const switched = press(patientFormOf(kavita), 'age');
    expect(changeOf(kavita, { ...switched, age: '30' })).toMatchObject({ age: 30 });
    expect(changeOf(kavita, { ...switched, age: ' 38 ' })).toBeNull();
    expect(changeOf(kavita, { ...switched, age: '' })).toMatchObject({
      date_of_birth: null,
    });
  });

  it('keeps a typed age behind the Birth date chip until a date is picked', () => {
    const switched = press(patientFormOf(lata), 'date');
    expect(switched).toMatchObject({ birthMode: 'date', dateOfBirth: null, age: '41' });
    expect(changeOf(lata, switched)).toBeNull();
    expect(isPatientFormChanged(switched, patientFormOf(lata))).toBe(false);

    const picked = { ...switched, ...pickedBirthDate('1985-06-02', '2026-12-30') };
    expect(changeOf(lata, picked)).toMatchObject({ date_of_birth: '1985-06-02' });
    // Back on Age the picked date stands, not the age it replaced
    expect(changeOf(lata, press(picked, 'age'))).toMatchObject({
      date_of_birth: '1985-06-02',
    });

    const emptied = { ...press(switched, 'age'), age: '' };
    expect(changeOf(lata, emptied)).toMatchObject({ date_of_birth: null });
  });

  it('keeps what a new patient’s other box holds', () => {
    const typed = { ...emptyPatientForm(), birthMode: 'age' as const, age: '34' };
    const onDate = press(typed, 'date');
    expect(patientInputOf(onDate, context)).toMatchObject({ age: 34, dateOfBirth: null });
    expect(press(onDate, 'age').age).toBe('34');

    const picked = {
      ...emptyPatientForm(),
      ...pickedBirthDate('1988-03-12', '2026-12-30'),
    };
    const onAge = press(picked, 'age');
    expect(onAge.age).toBe('38');
    expect(patientInputOf(onAge, context)).toMatchObject({
      age: null,
      dateOfBirth: '1988-03-12',
    });
    // Another age typed there waits behind the date, and comes back
    const other = press({ ...onAge, age: '30' }, 'date');
    expect(patientInputOf(other, context)).toMatchObject({ dateOfBirth: '1988-03-12' });
    expect(press(other, 'age').age).toBe('30');
  });

  it('asks to discard only when something would be lost', () => {
    const saved = patientFormOf(kavita);
    const onAge = press(saved, 'age');
    expect(isPatientFormChanged({ ...onAge, age: '30' }, saved)).toBe(true);
    // Emptied, then back on the date: the date is shown and stays
    expect(isPatientFormChanged(press({ ...onAge, age: '' }, 'date'), saved)).toBe(false);
    expect(isPatientFormChanged({ ...saved, types: ['lhr'] }, saved)).toBe(true);
    expect(
      isPatientFormChanged(press(emptyPatientForm(), 'age'), emptyPatientForm()),
    ).toBe(false);
  });

  it('changes nothing when the birthday comes while the drawer is open', () => {
    const born = patientRecord({ dateOfBirth: '1988-12-31', age: 37 });
    const opened = press(patientFormOf(born), 'age');
    expect(opened.age).toBe('37');
    // Past midnight at the clinic: 38 today
    vi.setSystemTime(new Date('2026-12-30T19:00:00Z'));
    expect(changeOf(born, opened)).toBeNull();
    expect(changeOf(born, { ...opened, age: '38' })).toBeNull();
    expect(changeOf(born, { ...opened, age: '36' })).toMatchObject({ age: 36 });
  });

  it('leaves an untouched typed age alone on a retry after its birthday', () => {
    const fields = patientInputOf({ ...patientFormOf(lata), address: 'Athwa' }, context);
    // The first try was saved and its answer lost; the age went up by one meanwhile
    const current = {
      ...lata,
      address: 'Athwa',
      age: 42,
      contactUpdatedAt: '2026-12-30T19:00:00.000Z',
    };
    expect(
      editChangeOf({ record: lata, current, sent: [fields], fields }).person,
    ).toBeNull();
  });
});
