import { describe, expect, it } from 'vitest';

import {
  leadingCharacters,
  personFirstName,
  personFullName,
  personInitials,
  personLetter,
  shortPersonName,
} from './person-name.ts';

describe('personFullName', () => {
  it('writes the name in full, without a missing last name', () => {
    expect(personFullName({ firstName: 'Dr. Drashti', lastName: 'Desai' })).toBe(
      'Dr. Drashti Desai',
    );
    expect(personFullName({ firstName: 'Riya', lastName: 'Shah' })).toBe('Riya Shah');
    expect(personFullName({ firstName: 'Meera', lastName: '' })).toBe('Meera');
    expect(personFullName({ firstName: 'Asha', lastName: null })).toBe('Asha');
    expect(personFullName({ firstName: 'Kiran' })).toBe('Kiran');
  });

  it('feeds the short name and the initials', () => {
    const name = personFullName({ firstName: 'Dr. Drashti', lastName: 'Desai' });
    expect(shortPersonName(name)).toBe('Dr. Drashti');
    expect(personInitials(personFullName({ firstName: 'Riya', lastName: 'Shah' }))).toBe(
      'RS',
    );
  });
});

describe('personFirstName', () => {
  it('reads the first name, a doctor with the title', () => {
    expect(personFirstName('Riya Shah')).toBe('Riya');
    expect(personFirstName('Dr. Drashti Desai')).toBe('Dr. Drashti');
    expect(personFirstName('Meera')).toBe('Meera');
  });
});

describe('a letter avatar for a name with an emoji', () => {
  it.each([
    ['🌷 Anaya', '🌷'],
    ['🌸 Priya 🌸', '🌸'],
    ['🌼 Meera', '🌼'],
    ['🇮🇳 Ravi', '🇮🇳'],
    ['👩🏽‍🍳 Chef Asha', '👩🏽‍🍳'],
    ['❤️ Kavya', '❤️'],
    ['🏴󠁧󠁢󠁥󠁮󠁧󠁿 Emma', '🏴󠁧󠁢󠁥󠁮󠁧󠁿'],
    ['1️⃣ Shop', '1️⃣'],
    ['Kavya Rao', 'K'],
    ['kavya', 'K'],
    ['प्रिया शर्मा', 'प'],
    ['فاطمة', 'ف'],
    ['', ''],
  ])('%s shows %s', (name, letter) => {
    expect(personLetter(name)).toBe(letter);
  });

  it('keeps every sign whole in two initials, two characters and a short name', () => {
    expect(personInitials('👨‍👩‍👧 🌷Anaya')).toBe('👨‍👩‍👧🌷');
    expect(leadingCharacters('A🌷b', 2)).toBe('A🌷');
    expect(shortPersonName('Riya 🌷Shah')).toBe('Riya 🌷.');
  });
});
