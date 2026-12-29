/*
 * The days a prescription's note names. A line keeps its days as a number of its own (`days`);
 * one written before kept them as the first words of its note, in the language of the person who
 * wrote it ("7 days · apply thin layer", "7 दिन"). They are read here in every language the
 * website has, so no reader's own language decides what an old note says.
 */

/** The longest a line runs: a year. */
export const RX_MAX_DAYS = 365;

/**
 * The words a number of days is followed by, in each language of the website (`rx.daysNote`), and
 * the shorthand "d". `rx-days.test.ts` holds this list against the locale files.
 */
const RX_DAY_WORDS: ReadonlySet<string> = new Set(
  [
    ['d', 'day', 'days'],
    ['día', 'días', 'dia', 'dias'],
    ['jour', 'jours'],
    ['Tag', 'Tage', 'Tagen'],
    ['giorno', 'giorni'],
    ['दिन', 'दिनों'],
    ['يوم', 'أيام', 'يوما', 'يومان', 'يومين'],
    ['日', '日間', '天', '일'],
  ]
    .flat()
    .map(readable),
);

/** Days a language writes without a number: Arabic's one and two. */
const RX_WORDED_DAYS: readonly (readonly [text: string, days: number])[] = [
  ['يوم واحد', 1],
  ['يومان', 2],
  ['يومين', 2],
];

/** The letters a word starts with ("days," → "days"). */
const LEADING_WORD = /^[\p{L}\p{M}]+/u;

/** Text as it is compared: one form of each accented letter, in small letters, no Arabic vowel marks. */
function readable(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\u064B-\u0652]/gu, '');
}

/** The first digit of each script a note may be typed in: Arabic, Persian, Hindi. */
const NATIVE_ZEROS = [0x0660, 0x06f0, 0x0966] as const;

/** Text with its digits as 0-9, letter for letter. */
function withPlainDigits(text: string): string {
  return text.replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F]/gu, (digit) => {
    const code = digit.codePointAt(0) ?? 0;
    const zero = NATIVE_ZEROS.find((first) => code >= first && code <= first + 9) ?? code;
    return String(code - zero);
  });
}

/**
 * What may follow a course: nothing, or a mark that ends it. "3 days a week", "2 days gap" and
 * "7 days on, 7 days off" are instructions, not a course, and stay whole.
 */
const COURSE_END = /^\s*(?:$|[·,;:.]|[–—-]\s)/u;

/** What separates a note's parts: spaces and punctuation. */
const isNoteSeparator = (character: string) => /[\s,;:.·–—-]/u.test(character);

/** The day word `text` starts with, or null. */
function dayWordOf(text: string): string | null {
  const word = LEADING_WORD.exec(text)?.[0];
  return word && RX_DAY_WORDS.has(readable(word)) ? word : null;
}

/** Text past the separators it starts with. */
function afterSeparators(text: string): string {
  let start = 0;
  while (start < text.length && isNoteSeparator(text.charAt(start))) start += 1;
  return text.slice(start);
}

/** Text without the separators at its ends, its inner spaces single. */
function trimSeparators(text: string): string {
  const lead = afterSeparators(text);
  let end = lead.length;
  while (end > 0 && isNoteSeparator(lead.charAt(end - 1))) end -= 1;
  return lead.slice(0, end).replace(/\s+/g, ' ');
}

/** The days `text` starts with and what follows them, or null. */
function leadingDays(text: string): { days: number; rest: string } | null {
  const lead = text.trimStart();
  for (const [worded, days] of RX_WORDED_DAYS) {
    const rest = lead.slice(worded.length);
    if (lead.startsWith(worded) && COURSE_END.test(rest)) return { days, rest };
  }
  const number = /^\d{1,3}/.exec(withPlainDigits(lead))?.[0] ?? '';
  const after = lead.slice(number.length).trimStart();
  const word = dayWordOf(after);
  const days = Number(number);
  if (!(word && days >= 1 && days <= RX_MAX_DAYS)) return null;
  const rest = after.slice(word.length);
  return COURSE_END.test(rest) ? { days, rest } : null;
}

/** The count a line's days and its note are joined by. */
const NOTE_JOINT = ' · ';

/**
 * An older note's leading days and the rest: "10 days, apply thin" → 10 and "apply thin"; "5d" →
 * 5 and "". A second count right after it ("10 days · 7 दिन" — the next person's days written over
 * a note nobody could read) is the older one and is dropped. A note that does not start with days
 * is kept whole, with none.
 */
export function rxSplitDays(remarks: string): { days: number | null; note: string } {
  const found = leadingDays(remarks);
  if (!found) return { days: null, note: remarks };
  const parts = afterSeparators(found.rest).trimEnd().split(NOTE_JOINT);
  while (parts[0] !== undefined && leadingDays(parts[0])?.rest.trim() === '')
    parts.shift();
  return { days: found.days, note: parts.join(NOTE_JOINT) };
}

/** The days a note names anywhere — "for 10 days", "5d", "10 Tage" — or null (H:4807). */
export function rxDaysIn(remarks: string): number | null {
  // ["10", " days, apply…"]: each number, then what follows it.
  const parts = withPlainDigits(remarks).split(/(\d+)/);
  for (let index = 1; index < parts.length; index += 2) {
    if (dayWordOf((parts[index + 1] ?? '').trimStart())) return Number(parts[index]);
  }
  return null;
}

/**
 * What a note says beyond the days it names — "10 days, apply thin layer" → "apply thin layer":
 * each number followed by a day word is left out, with the separators it leaves at the ends.
 */
export function rxNoteBeyondDays(remarks: string): string {
  // ["Apply for ", "10", " days, gently"]: each number, then what follows it.
  const parts = remarks.split(/(\d+)/);
  let kept = parts[0] ?? '';
  for (let index = 1; index < parts.length; index += 2) {
    const after = parts[index + 1] ?? '';
    const lead = after.trimStart();
    const word = dayWordOf(lead);
    kept += word ? lead.slice(word.length) : `${parts[index]}${after}`;
  }
  return trimSeparators(kept);
}
