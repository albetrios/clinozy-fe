import { describe, expect, it } from 'vitest';

import {
  fieldsChangedByBoth,
  joinContactEdits,
  otherValuesOf,
} from './contact-editor-join.ts';
import {
  type ContactEditorPhone,
  type ContactEditorValue,
  contactProblemsOf,
} from './contact-editor-value.ts';

const MAIN: ContactEditorPhone = { digits: '9825011241', whatsapp: true };
const SECOND: ContactEditorPhone = { digits: '9099055120', whatsapp: true };
const NEW_HERE: ContactEditorPhone = { digits: '9898012345', whatsapp: true };
const NEW_THERE: ContactEditorPhone = { digits: '9712300001', whatsapp: false };

const handles = (...typed: string[]) => typed.map((handle) => ({ handle }));

/** Rhea as both people opened her. */
const BASE: ContactEditorValue = {
  firstName: 'Rhea',
  lastName: 'Shah',
  phones: [MAIN, SECOND],
  instagram: handles('@rhea'),
  defaultChannel: 'whatsapp',
  preferences: ['no_calls', 'mornings'],
};

const join = (
  mine: Partial<ContactEditorValue>,
  theirs: Partial<ContactEditorValue>,
  base = BASE,
) =>
  joinContactEdits({ base, mine: { ...base, ...mine }, theirs: { ...base, ...theirs } });
const digits = (value: ContactEditorValue) => value.phones.map((row) => row.digits);

describe('two edits of one contact, joined', () => {
  it('is the colleague’s contact when nothing was typed here, in its order', () => {
    const theirs = {
      firstName: 'Riya',
      phones: [SECOND, NEW_THERE, MAIN],
      instagram: handles('@riya', '@rhea'),
      preferences: ['mornings'],
    };
    expect(join({}, theirs)).toEqual({ ...BASE, ...theirs });
  });

  it('is the draft when the colleague changed nothing', () => {
    const mine = { firstName: 'Riya ', phones: [NEW_HERE, MAIN], preferences: [] };
    expect(join(mine, {})).toEqual({ ...BASE, ...mine });
  });

  it('keeps every field typed here and takes every other from the colleague', () => {
    expect(
      join(
        { firstName: 'Riya', defaultChannel: 'call' },
        { firstName: 'Rheaa', lastName: 'Mehta', defaultChannel: 'instagram' },
      ),
    ).toMatchObject({ firstName: 'Riya', lastName: 'Mehta', defaultChannel: 'call' });
  });

  it('keeps both sides’ added numbers, and both sides’ removals', () => {
    expect(
      digits(
        join({ phones: [MAIN, SECOND, NEW_HERE] }, { phones: [MAIN, SECOND, NEW_THERE] }),
      ),
    ).toEqual(['9825011241', '9099055120', '9898012345', '9712300001']);
    // The second number removed here, one added there.
    expect(
      digits(join({ phones: [MAIN] }, { phones: [MAIN, SECOND, NEW_THERE] })),
    ).toEqual(['9825011241', '9712300001']);
    // Removed there, one added here.
    expect(
      digits(join({ phones: [MAIN, SECOND, NEW_HERE] }, { phones: [MAIN] })),
    ).toEqual(['9825011241', '9898012345']);
  });

  it('keeps one row of a number both added', () => {
    expect(
      digits(
        join({ phones: [MAIN, SECOND, NEW_HERE] }, { phones: [MAIN, NEW_HERE, SECOND] }),
      ),
    ).toEqual(['9825011241', '9099055120', '9898012345']);
  });

  it('counts every number the colleague saved as saved, one typed here too', () => {
    const saved = (row: ContactEditorPhone) => ({ ...row, stored: `+91${row.digits}` });
    const joined = join(
      { phones: [MAIN, SECOND, NEW_HERE] },
      { phones: [saved(MAIN), saved(SECOND), saved(NEW_HERE), saved(NEW_THERE)] },
    );
    expect(joined.phones).toEqual([MAIN, SECOND, NEW_HERE, NEW_THERE].map(saved));
  });

  it('counts every handle the colleague saved as saved, one typed here too', () => {
    const saved = (handle: string) => ({ handle, stored: handle });
    expect(
      join(
        { instagram: handles('@rhea', '@rhea.skin') },
        { instagram: [saved('@rhea'), saved('@rhea.skin'), saved('@riya')] },
      ).instagram,
    ).toEqual([saved('@rhea'), saved('@rhea.skin'), saved('@riya')]);
  });

  it('keeps a number edited here, and the one the colleague made of it', () => {
    const joined = join({ phones: [NEW_HERE, SECOND] }, { phones: [NEW_THERE, SECOND] });
    expect(digits(joined)).toEqual(['9898012345', '9099055120', '9712300001']);
  });

  it('takes the colleague’s main number unless it was changed here', () => {
    expect(
      digits(join({ phones: [MAIN, SECOND, NEW_HERE] }, { phones: [SECOND, MAIN] })),
    ).toEqual(['9099055120', '9825011241', '9898012345']);
    expect(
      digits(join({ phones: [SECOND, MAIN] }, { phones: [NEW_THERE, MAIN, SECOND] })),
    ).toEqual(['9099055120', '9825011241', '9712300001']);
    // The main number picked here is gone: theirs stands.
    expect(
      digits(join({ phones: [SECOND, MAIN] }, { phones: [NEW_THERE, MAIN] })),
    ).toEqual(['9712300001', '9825011241']);
  });

  it('joins a number’s WhatsApp mark as its own field', () => {
    const off = (row: ContactEditorPhone) => ({ ...row, whatsapp: false });
    expect(
      join({ phones: [off(MAIN), SECOND] }, { phones: [MAIN, off(SECOND)] }).phones,
    ).toEqual([off(MAIN), off(SECOND)]);
  });

  it('keeps a half-typed number and an empty row where they are', () => {
    const half = { digits: '98250', whatsapp: true };
    const empty = { digits: '', whatsapp: true };
    const joined = join({ phones: [half, SECOND, empty] }, { phones: [MAIN, NEW_THERE] });
    expect(digits(joined)).toEqual(['98250', '', '9712300001']);
    expect(contactProblemsOf(joined)).toMatchObject({ phones: ['length', null, null] });
  });

  it('keeps a saved landline as it is stored', () => {
    const landline = { digits: '2812345678', whatsapp: false, stored: '+912812345678' };
    expect(
      join({ firstName: 'Riya', phones: [MAIN] }, { phones: [MAIN, SECOND, landline] })
        .phones,
    ).toEqual([MAIN, landline]);
  });

  it('leaves an empty main row when each side removed the other’s last number', () => {
    const joined = join({ phones: [MAIN] }, { phones: [SECOND] });
    expect(joined.phones).toEqual([{ digits: '', whatsapp: true }]);
    expect(contactProblemsOf(joined)).toMatchObject({ phones: ['needed'] });
  });

  it('joins the handles and the preferences the same way', () => {
    const joined = join(
      {
        instagram: handles('@rhea ', '@rhea.skin', ''),
        preferences: ['mornings', 'hindi'],
      },
      {
        instagram: [{ handle: '@riya', stored: '@riya' }],
        preferences: ['no_calls', 'mornings', 'evenings'],
      },
    );
    expect(joined.instagram).toEqual([
      ...handles('@rhea.skin', ''),
      { handle: '@riya', stored: '@riya' },
    ]);
    expect(joined.preferences).toEqual(['mornings', 'hindi', 'evenings']);
  });

  it('drops nothing past a list’s most: the editor says so', () => {
    const rows = (from: number) =>
      Array.from({ length: 3 }, (_, at) => ({
        digits: `98250112${from + at}`,
        whatsapp: true,
      }));
    const joined = join(
      { phones: [MAIN, SECOND, ...rows(10)] },
      { phones: [MAIN, SECOND, ...rows(20)] },
    );
    expect(joined.phones).toHaveLength(8);
    expect(contactProblemsOf(joined)).toMatchObject({ tooManyPhones: true });
  });
});

describe('one field changed by both', () => {
  const both = (
    mine: Partial<ContactEditorValue>,
    theirs: Partial<ContactEditorValue>,
    known: Parameters<typeof fieldsChangedByBoth>[1] = [],
  ) =>
    fieldsChangedByBoth(
      { base: BASE, mine: { ...BASE, ...mine }, theirs: { ...BASE, ...theirs } },
      known,
    );

  it('names each one that all three hold differently', () => {
    expect(
      both(
        {
          firstName: 'Riya',
          lastName: 'Patel',
          defaultChannel: 'call',
          phones: [NEW_HERE, SECOND],
        },
        {
          firstName: 'Meera',
          lastName: '',
          defaultChannel: 'instagram',
          phones: [NEW_THERE, SECOND],
        },
      ),
    ).toEqual(['firstName', 'lastName', 'defaultChannel', 'primary']);
  });

  it('names none that one side left, or that both changed to the same', () => {
    expect(both({ firstName: 'Riya' }, { lastName: 'Mehta' })).toEqual([]);
    expect(both({ firstName: 'Meera ' }, { firstName: 'Meera' })).toEqual([]);
    expect(both({ phones: [SECOND, MAIN] }, { phones: [SECOND] })).toEqual([]);
    // A second number is no field of its own: both new ones stay in the list.
    expect(both({ phones: [MAIN, NEW_HERE] }, { phones: [MAIN, NEW_THERE] })).toEqual([]);
  });

  it('keeps one already known until the two agree', () => {
    expect(both({ firstName: 'Riya' }, {}, ['firstName'])).toEqual(['firstName']);
    expect(both({}, {}, ['firstName'])).toEqual([]);
  });

  it('never leaves a stray space standing over the colleague’s name', () => {
    expect(join({ firstName: 'Rhea ' }, { firstName: 'Meera' }).firstName).toBe('Meera');
  });

  it('cannot be a WhatsApp mark: two who both changed it agree', () => {
    for (const was of [true, false]) {
      const mark = (whatsapp: boolean) => [{ ...MAIN, whatsapp }];
      const joined = join(
        { phones: mark(!was) },
        { phones: mark(!was) },
        { ...BASE, phones: mark(was) },
      );
      expect(joined.phones).toEqual(mark(!was));
      // One of them alone changed it: that change stands.
      for (const [here, there] of [
        [was, !was],
        [!was, was],
      ] as const) {
        const one = join(
          { phones: mark(here) },
          { phones: mark(there) },
          { ...BASE, phones: mark(was) },
        );
        expect(one.phones).toEqual(mark(!was));
      }
    }
  });

  it('reads the saved values while the field holds another', () => {
    const saved = { ...BASE, firstName: 'Meera', lastName: '', phones: [NEW_THERE] };
    const fields = ['firstName', 'lastName', 'primary'] as const;
    expect(otherValuesOf(fields, { ...BASE, firstName: 'Riya' }, saved)).toEqual({
      firstName: 'Meera',
      lastName: '',
      primary: NEW_THERE,
    });
    expect(
      otherValuesOf(fields, { ...BASE, firstName: ' Meera', phones: [NEW_THERE] }, saved),
    ).toEqual({ lastName: '' });
    expect(otherValuesOf([], BASE, saved)).toEqual({});
  });
});
