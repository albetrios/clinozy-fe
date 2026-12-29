import { describe, expect, it } from 'vitest';

import {
  type Contact,
  CONTACT_PREFERENCE_TAG_PATTERN,
} from '@/shared/api/app/contacts-contracts.ts';
import { EMPTY_CONTACT_PROFILE } from '@/tests/utils/contact-doubles.ts';

import {
  type ContactEditorValue,
  contactFieldsOf,
  contactProblemsOf,
  contactValueName,
  contactValueOf,
  customPreferenceLabel,
  emptyContactValue,
  extraReachCount,
  isPresetPreference,
  primaryPhoneOf,
  splitTypedName,
  withCustomPreference,
  withPrimaryPhone,
} from './contact-editor-value.ts';

/** Rhea as `GET /app/contacts/:contact_id` reads her — her primary number second on the wire. */
const RHEA: Contact = {
  ...EMPTY_CONTACT_PROFILE,
  id: 'con_rhea00000000000000000',
  contactNumber: 12345,
  firstName: 'Rhea',
  lastName: 'Shah',
  name: 'Rhea Shah',
  primaryPhone: '+919825011241',
  email: null,
  instagramHandles: ['@rhea', '@rhea.skin'],
  defaultChannel: 'instagram',
  preferenceTags: ['no_calls', 'prefers_saturdays'],
  patientId: null,
  openLeadId: null,
  lastActivityAt: null,
  lastReceivedAt: null,
  isAwaitingReply: false,
  updatedAt: '2026-10-03T05:00:00.000Z',
  phones: [
    { phone: '+919099055120', isPrimary: false, isOnWhatsapp: false },
    { phone: '+919825011241', isPrimary: true, isOnWhatsapp: true },
  ],
};

/** Rhea with her clinic's landline as the second number — the API keeps any ten digits. */
const WITH_LANDLINE: Contact = {
  ...RHEA,
  phones: [
    { phone: '+917926301234', isPrimary: true, isOnWhatsapp: true },
    { phone: '+912812345678', isPrimary: false, isOnWhatsapp: false },
  ],
};

/** A value with its fields overridden. */
function valueWith(fields: Partial<ContactEditorValue>): ContactEditorValue {
  return { ...emptyContactValue('Rhea Shah', '+919825011241'), ...fields };
}

describe('a new contact', () => {
  it('starts on WhatsApp, the prefilled name split into its first word and the rest', () => {
    expect(emptyContactValue('Rhea Shah', '+919825011241')).toEqual({
      firstName: 'Rhea',
      lastName: 'Shah',
      phones: [{ digits: '9825011241', whatsapp: true }],
      instagram: [],
      defaultChannel: 'whatsapp',
      preferences: [],
    });
    expect(emptyContactValue('  Rhea   Kiran Shah ')).toMatchObject({
      firstName: 'Rhea',
      lastName: 'Kiran Shah',
    });
    expect(emptyContactValue('Rhea')).toMatchObject({ firstName: 'Rhea', lastName: '' });
  });

  it('starts blank, with one empty number on WhatsApp', () => {
    expect(emptyContactValue()).toMatchObject({
      firstName: '',
      lastName: '',
      phones: [{ digits: '', whatsapp: true }],
    });
  });
});

describe('a contact read from the API', () => {
  it('starts from its fields, the primary number first', () => {
    expect(contactValueOf(RHEA)).toEqual({
      firstName: 'Rhea',
      lastName: 'Shah',
      phones: [
        { digits: '9825011241', whatsapp: true, stored: '+919825011241' },
        { digits: '9099055120', whatsapp: false, stored: '+919099055120' },
      ],
      instagram: [
        { handle: '@rhea', stored: '@rhea' },
        { handle: '@rhea.skin', stored: '@rhea.skin' },
      ],
      defaultChannel: 'instagram',
      preferences: ['no_calls', 'prefers_saturdays'],
    });
  });

  it('reads a missing last name as empty', () => {
    expect(contactValueOf({ ...RHEA, lastName: null }).lastName).toBe('');
  });

  it('copies the lists, so an edit never reaches the read', () => {
    const value = contactValueOf(RHEA);
    value.instagram.push({ handle: '@new' });
    value.preferences.push('hindi');
    expect(RHEA.instagramHandles).toEqual(['@rhea', '@rhea.skin']);
    expect(RHEA.preferenceTags).toEqual(['no_calls', 'prefers_saturdays']);
  });
});

describe('the name', () => {
  it('joins the trimmed first and last names, or shows the first alone', () => {
    expect(contactValueName(valueWith({ firstName: ' Riya ', lastName: ' Shah ' }))).toBe(
      'Riya Shah',
    );
    expect(contactValueName(valueWith({ firstName: 'Riya', lastName: '  ' }))).toBe(
      'Riya',
    );
    expect(contactValueName(valueWith({ firstName: '', lastName: '' }))).toBe('');
  });
});

describe('a full name typed over a contact', () => {
  const MARY = { firstName: 'Mary Ann', lastName: 'Smith' };

  it('keeps a first name of two words together where the typed name still has it', () => {
    expect(splitTypedName('Mary Ann Patel', MARY)).toEqual({
      firstName: 'Mary Ann',
      lastName: 'Patel',
    });
    expect(splitTypedName('Mary Ann', MARY)).toEqual({
      firstName: 'Mary Ann',
      lastName: '',
    });
    // The first name corrected, the last name as it was.
    expect(splitTypedName('Mary Anne Smith', MARY)).toEqual({
      firstName: 'Mary Anne',
      lastName: 'Smith',
    });
    // Both corrected: as many words, split at the same place.
    expect(splitTypedName('Marie Anne Smyth', MARY)).toEqual({
      firstName: 'Marie Anne',
      lastName: 'Smyth',
    });
  });

  it('is the first word and the rest for any other name', () => {
    expect(splitTypedName('Rhea', MARY)).toEqual({ firstName: 'Rhea', lastName: '' });
    expect(splitTypedName(' Rhea  Shah ', MARY)).toEqual({
      firstName: 'Rhea',
      lastName: 'Shah',
    });
    expect(
      splitTypedName('Rhea Kiran Shah', { firstName: 'Rhea', lastName: 'Shah' }),
    ).toEqual({ firstName: 'Rhea', lastName: 'Kiran Shah' });
  });
});

describe('the numbers', () => {
  const phones = [
    { digits: '9825011241', whatsapp: true },
    { digits: '9099055120', whatsapp: false },
  ];

  it('moves a number first to make it the primary', () => {
    expect(withPrimaryPhone(phones, 1)).toEqual([phones[1], phones[0]]);
    expect(withPrimaryPhone(phones, 0)).toEqual(phones);
    expect(withPrimaryPhone(phones, 5)).toEqual(phones);
  });

  it('stores the primary in E.164 — none until it is a 10-digit mobile', () => {
    expect(primaryPhoneOf(valueWith({ phones }))).toBe('+919825011241');
    expect(
      primaryPhoneOf(valueWith({ phones: [{ digits: '98250', whatsapp: true }] })),
    ).toBeNull();
  });

  it('counts the reach beyond the primary for " · +N more"', () => {
    const value = valueWith({
      phones: [...phones, { digits: '', whatsapp: true }],
      instagram: [{ handle: '@rhea' }, { handle: ' ' }],
    });
    expect(extraReachCount(value)).toBe(2);
    expect(extraReachCount(emptyContactValue('Rhea', '+919825011241'))).toBe(0);
  });
});

describe('the preferences', () => {
  it('knows the presets by their tags', () => {
    expect(isPresetPreference('no_calls')).toBe(true);
    expect(isPresetPreference('after_six_pm')).toBe(true);
    expect(isPresetPreference('prefers_saturdays')).toBe(false);
    // A label is not a tag.
    expect(isPresetPreference('No calls')).toBe(false);
  });

  it('shows a custom tag with spaces', () => {
    expect(customPreferenceLabel('prefers_saturdays')).toBe('prefers saturdays');
  });

  const LABELS = { after_six_pm: 'After 6 pm', hindi: 'हिंदी', no_calls: 'No calls' };
  const add = (typed: string, preferences: readonly string[] = []) =>
    withCustomPreference({ preferences, typed, presetLabels: LABELS });

  it('keeps typed words whole as a tag: English letters, numbers and spaces, a number may come first', () => {
    expect(add('10 to 11 am only')).toEqual({
      preferences: ['10_to_11_am_only'],
      problem: null,
    });
    expect(add('  Prefers   Saturdays ', ['no_calls']).preferences).toEqual([
      'no_calls',
      'prefers_saturdays',
    ]);
    expect(add('42').preferences).toEqual(['42']);
    expect(add('x'.repeat(40)).preferences).toEqual(['x'.repeat(40)]);
    for (const tag of ['10_to_11_am_only', '42', 'x'.repeat(40)]) {
      expect(tag).toMatch(CONTACT_PREFERENCE_TAG_PATTERN);
    }
  });

  it('refuses anything else, the list as it was', () => {
    const kept = ['no_calls'];
    for (const typed of [
      'दोपहर के बाद',
      'બપોર પછી',
      '10:30 only',
      'Saturdays!',
      'call_me',
    ]) {
      expect(add(typed, kept), typed).toEqual({
        preferences: kept,
        problem: 'characters',
      });
    }
    for (const typed of ['x', 'x'.repeat(41)]) {
      expect(add(typed, kept), typed).toEqual({ preferences: kept, problem: 'length' });
    }
    const twelve = Array.from({ length: 12 }, (_, at) => `tag_${at}`);
    expect(add('one more', twelve)).toEqual({ preferences: twelve, problem: 'max' });
  });

  it('adds nothing twice, and nothing for a blank box', () => {
    const twelve = Array.from({ length: 12 }, (_, at) => `tag_${at}`);
    expect(add('Tag 3', twelve)).toEqual({ preferences: twelve, problem: null });
    expect(add('PREFERS saturdays', ['prefers_saturdays']).preferences).toEqual([
      'prefers_saturdays',
    ]);
    expect(add('   ', ['no_calls'])).toEqual({
      preferences: ['no_calls'],
      problem: null,
    });
  });

  it('selects a ready-made choice typed in its own words, in the language on screen too', () => {
    expect(add('no calls').preferences).toEqual(['no_calls']);
    expect(add('after 6 PM').preferences).toEqual(['after_six_pm']);
    expect(add('हिंदी').preferences).toEqual(['hindi']);
    expect(add('after 6 pm', ['after_six_pm']).preferences).toEqual(['after_six_pm']);
    // English words name it on a page in another language as well.
    expect(
      withCustomPreference({ preferences: [], typed: 'After 6 pm', presetLabels: {} })
        .preferences,
    ).toEqual(['after_six_pm']);
  });
});

describe('what the editor writes', () => {
  it('trims the names, and sends an empty last name as none', () => {
    expect(
      contactFieldsOf(valueWith({ firstName: '  Rhea ', lastName: ' Shah  ' })),
    ).toMatchObject({ firstName: 'Rhea', lastName: 'Shah' });
    expect(contactFieldsOf(valueWith({ lastName: '   ' })).lastName).toBeNull();
  });

  it('writes every number, the primary first, with their WhatsApp marks — an empty row is ignored', () => {
    const fields = contactFieldsOf(
      valueWith({
        phones: [
          { digits: '9825011241', whatsapp: true },
          { digits: '', whatsapp: true },
          { digits: '9099055120', whatsapp: false },
        ],
        instagram: [{ handle: ' @rhea ' }, { handle: '' }],
        defaultChannel: 'call',
        preferences: ['no_calls', 'prefers_saturdays'],
      }),
    );
    expect(fields).toEqual({
      firstName: 'Rhea',
      lastName: 'Shah',
      phones: [
        { phone: '+919825011241', isOnWhatsapp: true },
        { phone: '+919099055120', isOnWhatsapp: false },
      ],
      instagramHandles: ['@rhea'],
      defaultChannel: 'call',
      preferenceTags: ['no_calls', 'prefers_saturdays'],
    });
  });

  it('never drops a number that is not a full mobile: it goes as typed, for the server to refuse', () => {
    const { phones } = contactFieldsOf(
      valueWith({
        phones: [
          { digits: '982501124', whatsapp: true },
          { digits: '9099055120', whatsapp: true },
        ],
      }),
    );
    // The second number never becomes the primary in its place.
    expect(phones.map((entry) => entry.phone)).toEqual(['+91982501124', '+919099055120']);
  });

  it('sends a saved landline back exactly as stored, until its row is edited', () => {
    const value = contactValueOf(WITH_LANDLINE);
    expect(value.phones.map((entry) => entry.digits)).toEqual([
      '7926301234',
      '2812345678',
    ]);
    const renamed = contactFieldsOf({ ...value, firstName: 'Riya' });
    expect(renamed.phones).toEqual([
      { phone: '+917926301234', isOnWhatsapp: true },
      { phone: '+912812345678', isOnWhatsapp: false },
    ]);
    // Made the primary, it is still the saved number.
    expect(primaryPhoneOf({ ...value, phones: withPrimaryPhone(value.phones, 1) })).toBe(
      '+912812345678',
    );
  });

  it('cuts no list: more than the most goes as it is', () => {
    const fields = contactFieldsOf(
      valueWith({
        phones: Array.from({ length: 6 }, (_, at) => ({
          digits: `98250112${String(at).padStart(2, '0')}`,
          whatsapp: true,
        })),
        instagram: Array.from({ length: 6 }, (_, at) => ({ handle: `@rhea.${at}` })),
        preferences: Array.from({ length: 13 }, (_, at) => `tag_${'a'.repeat(at + 1)}`),
      }),
    );
    expect(fields.phones).toHaveLength(6);
    expect(fields.instagramHandles).toHaveLength(6);
    expect(fields.preferenceTags).toHaveLength(13);
  });
});

describe('what stops Done', () => {
  const full = { digits: '9825011241', whatsapp: true };
  const problemsOf = (phones: ContactEditorValue['phones']) =>
    contactProblemsOf(valueWith({ phones }));

  it('is nothing for a name and full numbers, an empty extra row ignored', () => {
    expect(problemsOf([full, { digits: '', whatsapp: true }])).toBeNull();
    expect(problemsOf([full, { digits: '9099055120', whatsapp: true }])).toBeNull();
  });

  it('marks every number that is not a full mobile, and says which rule it breaks', () => {
    expect(
      problemsOf([
        { digits: '982501124', whatsapp: true },
        full,
        { digits: '5555555555', whatsapp: true },
      ]),
    ).toMatchObject({ phones: ['length', null, 'start'] });
  });

  it('asks for the main number when its row is empty — another never takes its place', () => {
    expect(problemsOf([{ digits: '', whatsapp: true }, full])).toMatchObject({
      phones: ['needed', null],
    });
    expect(problemsOf([{ digits: '', whatsapp: true }])).toMatchObject({
      phones: ['needed'],
    });
  });

  it('lets a saved landline be, and asks for a full mobile once it is edited', () => {
    const value = contactValueOf(WITH_LANDLINE);
    expect(contactProblemsOf(value)).toBeNull();
    const [main, landline] = value.phones;
    const edited = { ...value, phones: [main!, { ...landline!, digits: '2812345679' }] };
    expect(contactProblemsOf(edited)).toMatchObject({ phones: [null, 'start'] });
    expect(contactFieldsOf(edited).phones[1]?.phone).toBe('+912812345679');
  });

  it('asks about a saved number whose row was emptied; a row added here and left empty is ignored', () => {
    const value = contactValueOf(RHEA);
    const [main, second] = value.phones;
    const emptied = { ...second!, digits: '' };
    const added = { digits: '', whatsapp: true };
    expect(
      contactProblemsOf({ ...value, phones: [main!, emptied, added] }),
    ).toMatchObject({ phones: [null, 'emptied', null] });
    // Removed with the ×, it is no question.
    expect(contactProblemsOf({ ...value, phones: [main!, added] })).toBeNull();
    expect(
      contactProblemsOf({ ...value, phones: [{ ...main!, digits: '' }] }),
    ).toMatchObject({ phones: ['needed'] });
  });

  it('asks about a saved handle whose row was emptied; a row added here and left empty is ignored', () => {
    const value = contactValueOf(RHEA);
    const [first, second] = value.instagram;
    const emptied = { ...first!, handle: ' ' };
    expect(
      contactProblemsOf({ ...value, instagram: [emptied, second!, { handle: '' }] }),
    ).toMatchObject({ handles: [true, false, false] });
    // Removed with the ×, or typed again, it is no question.
    expect(contactProblemsOf({ ...value, instagram: [second!] })).toBeNull();
    expect(
      contactProblemsOf({ ...value, instagram: [{ ...first!, handle: '@riya' }] }),
    ).toBeNull();
  });

  it('is a missing first name', () => {
    expect(contactProblemsOf(valueWith({ firstName: '  ' }))).toMatchObject({
      firstName: true,
    });
  });

  it('is a list past its most: six numbers, six handles, thirteen preferences', () => {
    expect(
      problemsOf(
        Array.from({ length: 6 }, (_, at) => ({ ...full, digits: `982501124${at}` })),
      ),
    ).toMatchObject({ tooManyPhones: true });
    expect(
      contactProblemsOf(
        valueWith({
          instagram: Array.from({ length: 6 }, (_, at) => ({ handle: `@rhea.${at}` })),
        }),
      ),
    ).toMatchObject({ tooManyHandles: true });
    expect(
      contactProblemsOf(
        valueWith({ preferences: Array.from({ length: 13 }, (_, at) => `tag_${at}`) }),
      ),
    ).toMatchObject({ tooManyPreferences: true });
    // Empty rows are not numbers.
    expect(
      problemsOf([
        ...Array.from({ length: 5 }, (_, at) => ({ ...full, digits: `982501124${at}` })),
        { digits: '', whatsapp: true },
      ]),
    ).toBeNull();
  });
});
