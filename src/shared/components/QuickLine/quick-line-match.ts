/*
 * The quick line's search (H:3790–3797): how a typed word matches a catalogue
 * entry, the best matches, the name to add as typed and Browse's narrowing —
 * the prototype's one engine, whatever the line adds (offerings, medicines).
 * Pure; the grammar that pulls numbers out of a line is the host's.
 */

import { foldDigits, type NumberMarks } from '@/lib/number-marks.ts';

import { digitsOf } from './quick-line-figures.ts';

/** What the search reads of an entry: its label and the extra words it answers to. */
export interface QuickLineSearchable {
  label: string;
  /** A composition, a category, search terms — matched like the label's words. */
  keywords?: string;
}

/** How many matches the line lists (H:3791 `slice(0, 8)`). */
export const QUICK_LINE_MATCH_LIMIT = 8;

/** The separators the label and keywords split into words on (H:3791). */
const WORD_BREAKS = /[\s\-·/,()]+/;

/** A name or a typed word as it is compared: lower case, every script's digits as 0–9. */
const comparable = (text: string) => foldDigits(text).toLowerCase();

/** A bare number, grouped or not. */
const NUMBER = /^\d[\d.,]*$/;

/**
 * The numbers a name carries ("Flubolt 400", "Vitamin D3 60,000"), their groups joined: names are
 * written the English way whoever types, or in the person's own marks (H:3861 `nums`).
 */
export function nameNumbers(label: string, marks?: NumberMarks): string[] {
  return comparable(label)
    .split(/[\s\-·/()]+/)
    .flatMap((word) => digitsOf(word) ?? digitsOf(word, marks) ?? []);
}

/** Whether `term` reads in order inside `text` (H:3791 `subq`): "flbt" in "flubolt400". */
function inOrder(term: string, text: string): boolean {
  let at = 0;
  for (const char of text) {
    if (char === term[at]) at += 1;
    if (at === term.length) return true;
  }
  return false;
}

/**
 * How well one word matches an entry — lower is better, `null` for no match
 * (H:3791): the label's start 0, the very number the label carries 0.5, a
 * word's start 1 (a keyword's 1.5), anywhere 2, its letters in order through
 * the label (three letters or more, never a number's digits) 4.
 */
export function quickLineWordScore(
  typed: string,
  entry: QuickLineSearchable,
): number | null {
  const word = comparable(typed);
  const label = comparable(entry.label);
  const keywords = comparable(entry.keywords ?? '');
  const startsIn = (text: string) =>
    text.split(WORD_BREAKS).some((part) => part.startsWith(word));
  if (label.startsWith(word)) return 0;
  if (label.split(WORD_BREAKS).includes(word) && NUMBER.test(word)) return 0.5;
  if (startsIn(label)) return 1;
  if (startsIn(keywords)) return 1.5;
  // "60000" finds "60,000", and the other way round
  if (`${label} ${keywords}`.replaceAll(',', '').includes(word.replaceAll(',', '')))
    return 2;
  if (NUMBER.test(word)) return null;
  if (word.length >= 3 && inOrder(word, label.replace(/\s+/g, ''))) return 4;
  return null;
}

/** How closely a word has to fit an entry: in its name, in its keywords too, or letter by letter. */
type WordFit = 'label' | 'keywords' | 'letters';

/** Whether a word matches an entry that closely ({@link quickLineWordScore}). */
export function wordFit(word: string, entry: QuickLineSearchable, fit: WordFit): boolean {
  const score = quickLineWordScore(
    word,
    fit === 'label' ? { label: entry.label } : entry,
  );
  return score !== null && (fit === 'letters' || score < 4);
}

/**
 * The line's matches (H:3790–3792): with words, the entries every word
 * matches, best first — the catalogue's order breaking ties; with none, the
 * often-used ones first and then the catalogue. At most eight.
 */
export function quickLineMatches<T extends QuickLineSearchable>(
  catalog: readonly T[],
  words: readonly string[],
  often: readonly T[] = [],
  limit = QUICK_LINE_MATCH_LIMIT,
): T[] {
  if (words.length === 0) {
    const rest = catalog.filter((entry) => !often.includes(entry));
    return [...often, ...rest].slice(0, limit);
  }
  const scored: { entry: T; score: number }[] = [];
  catalog.forEach((entry, index) => {
    let score = index / 1e4;
    for (const word of words) {
      const one = quickLineWordScore(word, entry);
      if (one === null) return;
      score += one;
    }
    scored.push({ entry, score });
  });
  scored.sort((a, b) => a.score - b.score);
  return scored.slice(0, limit).map((match) => match.entry);
}

/** Whether a typed name holds a price ("Peel @1,25") — never part of a name. */
export const holdsPrice = (name: string): boolean => /(?:^|\s)@/.test(name);

/**
 * The name a line adds "as typed" when the catalogue lacks it (H:3793): each
 * word capitalised — `null` with no words, when an entry has that name, or with
 * a word that starts with "@": a price half typed, never part of a name.
 */
export function quickLineTypedName(
  catalog: readonly QuickLineSearchable[],
  words: readonly string[],
): string | null {
  const term = words.join(' ');
  if (!term || holdsPrice(term)) return null;
  if (catalog.some((entry) => comparable(entry.label) === comparable(term))) return null;
  return term.replace(/(^|\s)\S/g, (start) => start.toUpperCase());
}

/** Browse's narrowing (H:3797): an entry stays when its label or keywords hold every word. */
export function quickLineBrowseMatches(
  entry: QuickLineSearchable,
  words: readonly string[],
): boolean {
  const text = comparable(`${entry.label} ${entry.keywords ?? ''}`);
  return words.every((word) => text.includes(comparable(word)));
}
