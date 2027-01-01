import type { I18nLocale } from '@/lib/i18n/locales.ts';
import { type ModuleLoader, onceAsync } from '@/lib/lazy-module.ts';

import type { ClinicalField } from '../../../shared/patient-clinical.ts';

/** The lists a smart note files words under (H:4918 `SNK`: no Later). */
type SmartNoteField = Exclude<ClinicalField, 'futureSuggestions'>;

/**
 * What the smart note recognises, per list (H:3702 `SN_DICT`): one key per
 * word of the prototype's dictionary — the same keys in every language.
 */
export const SMART_NOTE_KEYS = {
  complaints: [
    'hairFall',
    'itching',
    'tan',
    'tanning',
    'acne',
    'pimples',
    'pigmentation',
    'darkSpots',
    'redness',
    'dandruff',
    'dryness',
    'pain',
  ],
  diagnosis: [
    'melasma',
    'alopecia',
    'pih',
    'acneVulgaris',
    'dermatitis',
    'seborrheic',
    'fungalInfection',
    'vitiligo',
  ],
  treatmentSuggestions: ['peel', 'lhr', 'hydrafacial', 'prp', 'laser', 'microneedling'],
} as const satisfies Readonly<Record<SmartNoteField, readonly string[]>>;

/** The lists in the order their chips are filed. */
const SMART_NOTE_FIELDS = Object.keys(SMART_NOTE_KEYS) as SmartNoteField[];

/** One concept's words in a language — the first is how its chip reads. */
type SmartNoteWords = readonly [string, ...string[]];

/**
 * One language's smart-note words (`smart-note-words/<locale>.ts`): every
 * key of {@link SMART_NOTE_KEYS} with the words that name it.
 */
export type SmartNoteDictionary = {
  readonly [F in SmartNoteField]: Readonly<
    Record<(typeof SMART_NOTE_KEYS)[F][number], SmartNoteWords>
  >;
} & {
  /**
   * English words this language uses for something else — "tan" is Spanish
   * for "so" — which the note does not read under it.
   */
  readonly ignoreEnglish?: readonly string[];
  /**
   * The words that say a thing is absent (bug 93, NegEx): `before` the word
   * it denies ("no itching"), `after` it ("かゆみなし"), and the `stop` words
   * ("but", "so", "start") that end their reach early — a clause's
   * punctuation always does, and it never reaches past five words (twelve
   * characters in a script without spaces).
   */
  readonly negations?: SmartNoteNegations;
};

/** One language's negation words — see {@link SmartNoteDictionary}. */
export interface SmartNoteNegations {
  readonly before?: readonly string[];
  readonly after?: readonly string[];
  readonly stop?: readonly string[];
  /**
   * Before-negations that deny only the word right after them — Chinese 不
   * and 未: "不痒" denies, "不规则色素沉着" and "未经治疗的痤疮" do not.
   */
  readonly adjacent?: readonly string[];
  /**
   * After-negations that deny only the word right before them — "pain
   * free", "pain-free", not the "hair fall" of "hair fall, pain free" — and
   * never where they start a `before` one ("free of dandruff").
   */
  readonly adjacentAfter?: readonly string[];
  /**
   * The answers of a templated line — "itching: no", "acne? none",
   * "itching - nil": after a mark, at the end of the clause, they deny the
   * word before the mark.
   */
  readonly answers?: readonly string[];
  /**
   * Phrases that hold a negation word but deny nothing ("no improvement in
   * acne" — the acne is still there): a negation inside one is not read.
   */
  readonly pseudo?: readonly string[];
  /**
   * Words that deny a medicine only — "stop doxy", "allergic to doxy", "no
   * response to doxy" (a drug that failed; the complaint is still there).
   * They, and the `stop` words, never name a medicine on their own ("Start
   * Cream" needs its whole name).
   */
  readonly medicineBefore?: readonly string[];
  readonly medicineAfter?: readonly string[];
  /**
   * Japanese and Korean: an `after` word denies a word only when at most
   * one of these `particles` stands between them ("かゆみはない", not
   * "シミが少ない") — or more of its words joined by the `joiners`
   * ("かゆみや赤みはない" denies both).
   */
  readonly particles?: readonly string[];
  readonly joiners?: readonly string[];
}

/** What a note is read with: the UI language's words, then English (none under English). */
export interface SmartNoteReading {
  own: SmartNoteDictionary;
  english?: SmartNoteDictionary;
}

type DictionaryLoader = ModuleLoader<SmartNoteDictionary>;

/**
 * Each language's words, fetched on first use and never in the entry chunk —
 * one explicit import per locale, as the namespaces load
 * (`i18n-resources.multi.ts`), never a template glob.
 */
const DICTIONARY_LOADERS: Readonly<Record<I18nLocale, DictionaryLoader>> = {
  en: onceAsync(() => import('./smart-note-words/en.ts').then((module) => module.WORDS)),
  es: onceAsync(() => import('./smart-note-words/es.ts').then((module) => module.WORDS)),
  zh: onceAsync(() => import('./smart-note-words/zh.ts').then((module) => module.WORDS)),
  fr: onceAsync(() => import('./smart-note-words/fr.ts').then((module) => module.WORDS)),
  de: onceAsync(() => import('./smart-note-words/de.ts').then((module) => module.WORDS)),
  ja: onceAsync(() => import('./smart-note-words/ja.ts').then((module) => module.WORDS)),
  pt: onceAsync(() => import('./smart-note-words/pt.ts').then((module) => module.WORDS)),
  ar: onceAsync(() => import('./smart-note-words/ar.ts').then((module) => module.WORDS)),
  hi: onceAsync(() => import('./smart-note-words/hi.ts').then((module) => module.WORDS)),
  ko: onceAsync(() => import('./smart-note-words/ko.ts').then((module) => module.WORDS)),
  it: onceAsync(() => import('./smart-note-words/it.ts').then((module) => module.WORDS)),
};

/**
 * The words a note is read with under `locale` — its own, and the English a
 * clinician may type in any language — each fetched once; a failed fetch is
 * tried again on the next call.
 */
export async function loadSmartNoteReading(
  locale: I18nLocale,
): Promise<SmartNoteReading> {
  const [own, english] = await Promise.all([
    DICTIONARY_LOADERS[locale](),
    DICTIONARY_LOADERS.en(),
  ]);
  return own === english ? { own } : { own, english };
}

/** Latin accents, once NFKD has split them off their letters (é → e + ◌́). */
const LATIN_ACCENTS = /[̀-ͯ]/g;
/** Arabic tatweel, short vowels, shadda, sukun and the hamza / madda NFKD splits off (أ → ا + ◌ٔ). */
const ARABIC_MARKS = /ـ|[ً-ٟ]|ٰ/g;
/** The Devanagari nukta (ड़ → ड + ◌़) — often left out when typing. */
const NUKTA = /़/g;
/** Invisible format characters — joiners, direction marks, soft hyphens. */
const FORMAT = /\p{Cf}/gu;

/**
 * A text as the note compares it — case and accents folded (NFKD; "Rötung"
 * reads as "rotung", full-width "ＰＲＰ" as "prp"), Arabic vowel marks,
 * hamza seats, ى and ة and the Devanagari nukta folded the same way, runs
 * of white space as one.
 */
export function foldSmartNoteText(text: string): string {
  return text
    .normalize('NFKD')
    .replace(LATIN_ACCENTS, '')
    .replace(ARABIC_MARKS, '')
    .replace(NUKTA, '')
    .replace(FORMAT, '')
    .normalize('NFC')
    .toLowerCase()
    .replaceAll('ß', 'ss')
    .replaceAll('ٱ', 'ا')
    .replaceAll('ى', 'ي')
    .replaceAll('ة', 'ه')
    .replace(/\s+/g, ' ');
}

/** Scripts written without spaces between words: a word of theirs is found anywhere. */
const SPACELESS =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
/** A word of at most this many letters must stand alone — "tan" is not the "tan" of "important". */
const SHORT_WORD = 3;
/** The scripts whose letters would carry a short word on into a longer one. */
const WORD_SCRIPTS = [
  /\p{Script=Latin}/u,
  /\p{Script=Arabic}/u,
  /\p{Script=Devanagari}/u,
] as const;
const LETTER_OR_MARK = /[\p{L}\p{M}]/u;

/** Whether `char` is a letter of `word`'s own script — one that would make it a longer word. */
function continues(word: string, char: string | undefined): boolean {
  if (char === undefined || !LETTER_OR_MARK.test(char)) return false;
  const script = WORD_SCRIPTS.find((pattern) => pattern.test(word));
  return script ? script.test(char) : true;
}

const ARABIC_LETTER = /\p{Script=Arabic}/u;
/**
 * The letters Arabic joins to the front of a word (bug 103): "and" (و),
 * "so" (ف), "with / like / for" (ب ك ل), the article (ال) and their
 * combinations — "وألم" is "and pain", "بالليزر" "with the laser".
 */
const ARABIC_PREFIXES: ReadonlySet<string> = new Set(
  ['', 'و', 'ف'].flatMap((conjunction) =>
    ['', 'ال', 'بال', 'كال', 'لال', 'لل', 'ب', 'ك', 'ل']
      .map((rest) => conjunction + rest)
      .filter((prefix) => prefix !== ''),
  ),
);

/**
 * Whether the letters just before `at` leave the word there standing alone:
 * no letter of its script, or — for an Arabic word — only its joined prefixes.
 */
function startsWord(text: string, word: string, at: number): boolean {
  if (!continues(word, text[at - 1])) return true;
  if (!ARABIC_LETTER.test(word)) return false;
  let from = at;
  while (from > 0 && LETTER_OR_MARK.test(text[from - 1] ?? '')) from -= 1;
  const prefix = text.slice(from, at);
  return ARABIC_PREFIXES.has(prefix);
}

/**
 * Where the folded `text` holds the folded `word` — every start. A `whole`
 * word must stand alone (its Arabic prefixes aside); otherwise it is found
 * anywhere, as the prototype's `includes`.
 */
function matchesIn(text: string, word: string, whole: boolean): number[] {
  const found: number[] = [];
  if (word === '') return found;
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
    if (
      !whole ||
      (startsWord(text, word, at) && !continues(word, text[at + word.length]))
    ) {
      found.push(at);
    }
  }
  return found;
}

/**
 * Where a dictionary word is found: anywhere (the prototype's `includes` —
 * "hyperpigmentation", "Gesichtsakne", "والحكة"), but a short word must
 * stand alone — "tan" is not the "tan" of "important"; Japanese "PRPを"
 * still is.
 */
function chipMatchesIn(text: string, word: string): number[] {
  const letters = [...word].filter((char) => /\p{L}/u.test(char)).length;
  return matchesIn(text, word, !SPACELESS.test(word) && letters <= SHORT_WORD);
}

/** Where a negation or stop word stands — whole, except in a script without spaces. */
function wordMatchesIn(text: string, word: string): number[] {
  return matchesIn(text, word, !SPACELESS.test(word));
}

/** What ends a clause — and with it a negation's reach. */
const CLAUSE_BREAK = /[,.;:!?\n،؛。，、；！？—]/u;
const DIGIT = /\d/;

/**
 * Whether the break character at `at` really breaks — a point between two
 * digits ("0.5 mg", "2.5 months") is a decimal point, not a stop.
 */
function breaksAt(text: string, at: number, breaks: RegExp): boolean {
  const char = text[at] ?? '';
  if (!breaks.test(char)) return false;
  return !(
    char === '.' &&
    DIGIT.test(text[at - 1] ?? '') &&
    DIGIT.test(text[at + 1] ?? '')
  );
}

/** A found word: where it starts and ends in the folded note. */
interface Span {
  start: number;
  end: number;
}

/**
 * Found words sorted by where they start (the longer first at one place),
 * so the ones near a place are looked up without reading them all (bug 93:
 * a long note read in linear time).
 */
interface SpanIndex {
  spans: readonly Span[];
  /** The longest word's length — how far before a place a word covering it may start. */
  longest: number;
}

function indexSpans(spans: readonly Span[]): SpanIndex {
  const sorted = [...spans].sort(
    (left, right) => left.start - right.start || right.end - left.end,
  );
  let longest = 0;
  for (const span of sorted) longest = Math.max(longest, span.end - span.start);
  return { spans: sorted, longest };
}

/** The indexed words starting from `from` to `to`, both included, in order. */
function startingIn(index: SpanIndex, from: number, to: number): Span[] {
  const { spans } = index;
  let low = 0;
  let high = spans.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((spans[middle]?.start ?? 0) < from) low = middle + 1;
    else high = middle;
  }
  const found: Span[] = [];
  for (let at = low; at < spans.length; at += 1) {
    const span = spans[at];
    if (span === undefined || span.start > to) break;
    found.push(span);
  }
  return found;
}

/** The indexed words that overlap `span`. */
function overlapping(index: SpanIndex, span: Span): Span[] {
  return startingIn(index, span.start - index.longest, span.end - 1).filter(
    (word) => word.end > span.start,
  );
}

/** A folded note and what is counted once to read it: its clauses and its words. */
interface NoteLayout {
  text: string;
  /** How many clause breaks stand before each place. */
  clauseBreaks: Int32Array;
  /** How many words (runs without a space) start before each place… */
  wordStarts: Int32Array;
  /** …and where each word starts. */
  wordStartAt: readonly number[];
}

function layOut(text: string): NoteLayout {
  const clauseBreaks = new Int32Array(text.length + 1);
  const wordStarts = new Int32Array(text.length + 1);
  const wordStartAt: number[] = [];
  for (let at = 0; at < text.length; at += 1) {
    const startsHere = text[at] !== ' ' && (at === 0 || text[at - 1] === ' ');
    if (startsHere) wordStartAt.push(at);
    clauseBreaks[at + 1] =
      (clauseBreaks[at] ?? 0) + (breaksAt(text, at, CLAUSE_BREAK) ? 1 : 0);
    wordStarts[at + 1] = (wordStarts[at] ?? 0) + (startsHere ? 1 : 0);
  }
  return { text, clauseBreaks, wordStarts, wordStartAt };
}

/**
 * Negation words found in a script with spaces (reach counted in words) and
 * in one without (reach counted in characters), looked up apart.
 */
interface NegationGroup {
  spaced: SpanIndex;
  spaceless: SpanIndex;
}

/** The folded negation words a note is read with, each found once per note. */
interface NegationSpans {
  before: NegationGroup;
  after: NegationGroup;
  adjacent: SpanIndex;
  adjacentAfter: SpanIndex;
  answers: SpanIndex;
  stop: SpanIndex;
  /** Japanese / Korean particles and joiners (see {@link SmartNoteNegations}). */
  particles: readonly string[];
  joiners: readonly string[];
  /** Where every chip word stands — the words joiners may link. */
  words: SpanIndex;
  /**
   * How far particles, joiners and chip words carry on from each place —
   * where a Japanese / Korean `after` negation may stand (see {@link particleGap}).
   */
  carry: () => Int32Array;
}

/** How far a negation reaches: the words between it and the word it denies… */
const NEGATION_REACH_WORDS = 4;
/** …or, in a script without spaces, the characters. */
const NEGATION_REACH_CHARACTERS = 12;
/** The most UTF-16 units {@link NEGATION_REACH_CHARACTERS} characters take. */
const NEGATION_REACH_UNITS = NEGATION_REACH_CHARACTERS * 2;

/** Every place the folded `words` stand in `text`. */
function spansOf(text: string, words: ReadonlySet<string>): Span[] {
  return [...words].flatMap((word) =>
    wordMatchesIn(text, word).map((start) => ({ start, end: start + word.length })),
  );
}

/** The found negation words split by script (see {@link NegationGroup}). */
function groupSpans(text: string, spans: readonly Span[]): NegationGroup {
  const spaceless = (span: Span) => SPACELESS.test(text.slice(span.start, span.end));
  return {
    spaced: indexSpans(spans.filter((span) => !spaceless(span))),
    spaceless: indexSpans(spans.filter(spaceless)),
  };
}

/** Whether `text` between `from` and `to` stays in one clause. */
function oneClause(layout: NoteLayout, from: number, to: number): boolean {
  return layout.clauseBreaks[to] === layout.clauseBreaks[from];
}

/** How many words stand between `from` and `to` — as many as `split(' ')` finds there. */
function wordsBetween(layout: NoteLayout, from: number, to: number): number {
  if (from >= to) return 0;
  const { text, wordStarts } = layout;
  const partial = from > 0 && text[from] !== ' ' && text[from - 1] !== ' ' ? 1 : 0;
  return (wordStarts[to] ?? 0) - (wordStarts[from] ?? 0) + partial;
}

/** Whether no stop word stands between `from` and `to`. */
function noStopBetween(stops: SpanIndex, from: number, to: number): boolean {
  return !startingIn(stops, from, to).some((stop) => stop.end <= to);
}

/** Whether the gap from a negation to its word is within the negation's reach. */
function withinReach(
  layout: NoteLayout,
  spaceless: boolean,
  from: number,
  to: number,
): boolean {
  if (spaceless) {
    return (
      to - from <= NEGATION_REACH_UNITS &&
      [...layout.text.slice(from, to)].length <= NEGATION_REACH_CHARACTERS
    );
  }
  return wordsBetween(layout, from, to) <= NEGATION_REACH_WORDS;
}

/**
 * How far particles, joiners, chip words and spaces carry on from each
 * place of the note — nothing else can stand in a {@link particleGap}.
 */
function carryOf(text: string, negations: Omit<NegationSpans, 'carry'>): Int32Array {
  const carry = new Int32Array(text.length + 1);
  const wordEnds = new Map<number, number>();
  for (const word of negations.words.spans) {
    wordEnds.set(word.start, Math.max(wordEnds.get(word.start) ?? 0, word.end));
  }
  const links = [...negations.particles, ...negations.joiners].filter(
    (link) => link !== '',
  );
  carry[text.length] = text.length;
  for (let at = text.length - 1; at >= 0; at -= 1) {
    let next = wordEnds.get(at) ?? at;
    for (const link of links) {
      if (text.startsWith(link, at)) next = Math.max(next, at + link.length);
    }
    if (next === at && /\s/.test(text[at] ?? '')) next = at + 1;
    carry[at] = next === at ? at : (carry[next] ?? next);
  }
  return carry;
}

/**
 * Where the note goes on after `span`: past the longest chip word holding it
 * (痛 in 痛み, "démangeaison" in "démangeaisons") that ends by `to`.
 */
function gapStart(span: Span, to: number, negations: NegationSpans): number {
  let from = span.end;
  for (const word of overlapping(negations.words, span)) {
    if (word.end <= to) from = Math.max(from, word.end);
  }
  return from;
}

/**
 * Whether the gap from a word to the Japanese / Korean negation after it is
 * only a particle — or more chip words, each after a joiner ("かゆみや赤みは").
 * The gap starts after the longest chip word holding the word (痛 in 痛み).
 */
function particleGap(text: string, span: Span, to: number, negations: NegationSpans) {
  const from = gapStart(span, to, negations);
  let gap = '';
  let at = from;
  for (const word of startingIn(negations.words, from, to)) {
    if (word.start < at || word.end > to) continue;
    gap += `${text.slice(at, word.start)}\u0000`;
    at = word.end;
  }
  gap = (gap + text.slice(at, to)).replace(/\s+/g, '');
  for (;;) {
    if (gap === '' || negations.particles.includes(gap)) return true;
    const joiner = negations.joiners.find(
      (candidate) => gap.startsWith(candidate) && gap[candidate.length] === '\u0000',
    );
    if (joiner === undefined) return false;
    gap = gap.slice(joiner.length + 1);
  }
}

/** The mark between a templated line's word and its answer ("itching: no", "acne? none"). */
const ANSWER_MARK = /^ ?[:?=\-–—]+ ?$/u;

/**
 * Whether the word at `span` is denied: a `before` negation earlier in its
 * clause, or an `after` one later in it, at most five words away, with no
 * stop word between — "and" is no stop ("no itching and redness" denies
 * both, as NegEx reads it); an `adjacent` one right before it, an
 * `adjacentAfter` one right after it ("pain free"); an answer past a mark
 * ("itching: no"); a Japanese / Korean `after` one past a particle at most.
 * Only the negations near the word are read, so a long note reads in
 * linear time.
 */
function negated(layout: NoteLayout, span: Span, negations: NegationSpans): boolean {
  const { text } = layout;
  const denied = (spaceless: boolean, from: number, to: number) =>
    withinReach(layout, spaceless, from, to) &&
    oneClause(layout, from, to) &&
    noStopBetween(negations.stop, from, to);
  const wordsBack = layout.wordStartAt[(layout.wordStarts[span.start] ?? 0) - 5] ?? 0;
  const before = (index: SpanIndex, spaceless: boolean, lowest: number) =>
    startingIn(index, lowest - index.longest, span.start).some(
      (word) => word.end <= span.start && denied(spaceless, word.end, span.start),
    );
  if (
    before(negations.before.spaced, false, wordsBack) ||
    before(negations.before.spaceless, true, span.start - NEGATION_REACH_UNITS)
  ) {
    return true;
  }
  const adjacent = startingIn(
    negations.adjacent,
    span.start - 1 - negations.adjacent.longest,
    span.start,
  ).some(
    (word) => word.end <= span.start && text.slice(word.end, span.start).trim() === '',
  );
  // After the longest chip word holding it — "démangeaison" in "démangeaisons: non".
  const wordEnd = gapStart(span, text.length, negations);
  const adjacentAfter = startingIn(negations.adjacentAfter, wordEnd, wordEnd + 1).some(
    (word) => /^[ -]?$/.test(text.slice(wordEnd, word.start)),
  );
  const answered = startingIn(negations.answers, wordEnd, wordEnd + 6).some((word) => {
    // Spaces only, never a line break: "Itching: no⏎Redness: yes" ends its answer at the break.
    const rest = text
      .slice(word.end, word.end + 8)
      .replace(/^[ \t]+/, '')
      .slice(0, 2);
    return (
      ANSWER_MARK.test(text.slice(wordEnd, word.start)) &&
      (rest === '' || /^[\r\n]/.test(rest) || breaksAt(rest, 0, CLAUSE_BREAK))
    );
  });
  if (adjacent || adjacentAfter || answered) return true;
  const wordsOn =
    layout.wordStartAt[(layout.wordStarts[span.end] ?? 0) + 5] ?? text.length;
  const spacedAfter = startingIn(negations.after.spaced, span.end, wordsOn).some((word) =>
    denied(false, span.end, word.start),
  );
  if (spacedAfter) return true;
  if (negations.particles.length === 0) {
    return startingIn(
      negations.after.spaceless,
      span.end,
      span.end + NEGATION_REACH_UNITS,
    ).some((word) => denied(true, span.end, word.start));
  }
  const carry = negations.carry();
  let farthest = carry[span.end] ?? span.end;
  for (const word of overlapping(negations.words, span)) {
    farthest = Math.max(farthest, carry[word.end] ?? word.end);
  }
  return startingIn(negations.after.spaceless, span.end, farthest).some((word) =>
    particleGap(text, span, word.start, negations),
  );
}

/** The shortest note the smart note reads (H:4917 `length < 3`)… */
const SMART_NOTE_MIN = 3;
/** …and in a script without spaces, where two characters are a word ("脱发"). */
const SMART_NOTE_MIN_SPACELESS = 2;

/** One chip a smart note files, and the part of the note it came from. */
export interface SmartNoteChip {
  field: ClinicalField;
  text: string;
  /** The part of the note (between commas, stops, lines) that named it. */
  source: string;
}

/** What a smart note recognised: the chips for the clinical lists, and the medicines. */
export interface SmartNoteFindings {
  chips: SmartNoteChip[];
  /** The catalogue's medicines the note names by their own word (bug 100). */
  medicines: string[];
  /** For each of {@link medicines}, in its order, the part of the note that named it. */
  medicineSources: string[];
  /** The parts of the note that filed nothing, joined with ", " — what the box keeps. */
  leftover: string;
}

/** What splits a note into parts (SW4): commas, stops and lines in every script. */
const PART_BREAK = /[,،;؛.。、，\n]/u;

/** One part of the note: its typed text and where its folded text sits. */
interface NotePart {
  typed: string;
  /** Where it sits in the folded note… */
  start: number;
  end: number;
  /** …and in the note as typed. */
  from: number;
  to: number;
}

/**
 * The note folded part by part, its break characters kept as typed (so a
 * line still ends a clause), and each part's place in it.
 */
function foldByParts(note: string): { text: string; parts: NotePart[] } {
  const parts: NotePart[] = [];
  let text = '';
  let from = 0;
  for (let at = 0; at <= note.length; at += 1) {
    const char = note[at];
    if (at < note.length && !breaksAt(note, at, PART_BREAK)) continue;
    const folded = foldSmartNoteText(note.slice(from, at));
    parts.push({
      typed: note.slice(from, at).trim(),
      start: text.length,
      end: text.length + folded.length,
      from,
      to: at,
    });
    text += folded + (char ?? '');
    from = at + 1;
  }
  return { text, parts };
}

/** Whether a found word lies (at least partly) in a part of the note. */
function overlaps(part: Span, span: Span): boolean {
  return span.start < part.end && part.start < span.end;
}

/**
 * The words a medicine name never stands on alone (bug 100): forms, body
 * parts and strengths every catalogue repeats — "Hair Growth Serum" is not
 * named by "hair fall".
 */
const GENERIC_MEDICINE_WORDS: ReadonlySet<string> = new Set([
  'hair',
  'skin',
  'face',
  'facial',
  'scalp',
  'body',
  'eye',
  'lip',
  'nail',
  'foot',
  'hand',
  'serum',
  'cream',
  'gel',
  'lotion',
  'solution',
  'tablet',
  'tablets',
  'tab',
  'tabs',
  'capsule',
  'capsules',
  'cap',
  'caps',
  'oil',
  'wash',
  'face-wash',
  'shampoo',
  'conditioner',
  'spray',
  'drop',
  'drops',
  'ointment',
  'soap',
  'sunscreen',
  'spf',
  'growth',
  'anti',
  'plus',
  'forte',
  'kit',
  'foam',
  'mist',
  'xl',
  'sr',
  'er',
  'ds',
  'mr',
  'cr',
  'syrup',
  'suspension',
  'injection',
  'inj',
  'cleanser',
  'moisturizer',
  'moisturiser',
  'toner',
  'powder',
  'paste',
  'patch',
  'sachet',
  'granules',
  'liquid',
  'emulsion',
  'topical',
  'oral',
  'daily',
  'night',
  'day',
  'care',
  'max',
  'ultra',
  'advanced',
  'gentle',
  'mild',
  'extra',
  'vitamin',
  'vit',
  'acid',
]);
/**
 * Everyday words a brand may start with (bug 100): "Acne Clear Gel" is not
 * named by "skin is clear now" — such a word needs the name's next word too.
 */
const COMMON_WORDS: ReadonlySet<string> = new Set([
  'clear',
  'sun',
  'glow',
  'bright',
  'protect',
  'repair',
  'calm',
  'fresh',
  'pure',
  'white',
  'soft',
  'smooth',
  'care',
  'daily',
  'night',
  'day',
  'gold',
  'active',
  'derma',
  'skin',
  'hair',
  'face',
  'body',
  'natural',
  'plus',
  'ultra',
  'max',
  'advanced',
]);
/** A name's own word shorter than this, in a name of two words or more, needs its neighbour. */
const DISTINCT_LETTERS = 5;
/** A number, a dose or a unit — "400", "5%", "mg" — never a medicine's own word. */
const DOSE = /^\d|%$|^(?:mg|ml|gm|g|mcg|iu)$/;
const LETTER = /\p{L}/u;

/** How many letters a token has. */
function letterCount(token: string): number {
  return [...token].filter((char) => LETTER.test(char)).length;
}

/**
 * What a medicine name is looked for by: its own word — with its neighbour
 * when that word is everyday or short ("clear gel", "vit. c") — or all its
 * words in order; and the strength written right after the own word.
 */
function medicineWords(tokens: readonly string[], noteWords: ReadonlySet<string>) {
  const index = tokens.findIndex(
    (token) =>
      letterCount(token) >= 3 &&
      !DOSE.test(token) &&
      !GENERIC_MEDICINE_WORDS.has(token) &&
      !noteWords.has(token),
  );
  const own = tokens[index];
  if (own === undefined) {
    return { needed: tokens.filter((token) => !DOSE.test(token)), strength: undefined };
  }
  const next = tokens[index + 1];
  const previous = tokens[index - 1];
  const weak =
    COMMON_WORDS.has(own) || (tokens.length >= 2 && letterCount(own) < DISTINCT_LETTERS);
  const strength = next !== undefined && DOSE.test(next) ? next : undefined;
  if (!weak || tokens.length < 2 || strength !== undefined) {
    return { needed: [own], strength };
  }
  const phrase = next === undefined ? `${previous ?? ''} ${own}` : `${own} ${next}`;
  return { needed: [phrase.trim()], strength };
}

/** A unit written after a strength — "200mg", "5 %". */
const STRENGTH_UNIT = /^ ?(?:mg|ml|gm|g|mcg|iu|%)(?![\p{L}\p{N}])/u;

/**
 * Whether the note writes `strength` right after `head` — "minoxidil 10%",
 * "minoxidil 10 %", "doxy-100", "doxy 200mg".
 */
function strengthAfter(text: string, head: Span, strength: string | undefined): boolean {
  if (strength === undefined) return false;
  const rest = text
    .slice(head.end, head.end + strength.length + 8)
    .replace(/^[ -]/, '')
    .replace(/^([\d.]+) %/, '$1%');
  if (!rest.startsWith(strength)) return false;
  const tail = rest.slice(strength.length).replace(STRENGTH_UNIT, '');
  return !/^[\p{L}\p{N}]/u.test(tail);
}

/**
 * The medicines of the catalogue the note names (bug 100): by the name's
 * first own word — at least three letters, not a dose, not a generic word,
 * not a smart-note word — standing whole (with its next word when it is an
 * everyday or short one); a name with none needs all its words, in order.
 * Never on words a chip used, never where the note denies it ("no doxy",
 * "stop doxy"). Where the note writes a strength ("minoxidil 10%"), the
 * names that share the word but not the strength drop out.
 */
function findMedicines(
  layout: NoteLayout,
  medicineNames: readonly string[],
  noteWords: ReadonlySet<string>,
  usedByChips: SpanIndex,
  negations: readonly NegationSpans[],
): { name: string; spans: Span[] }[] {
  const { text } = layout;
  const free = (span: Span) => overlapping(usedByChips, span).length === 0;
  const allowed = (head: Span) =>
    free(head) && !negations.some((negation) => negated(layout, head, negation));
  const found: { name: string; spans: Span[]; head: Span; exact: boolean }[] = [];
  for (const name of medicineNames) {
    const tokens = foldSmartNoteText(name)
      .trim()
      .split(' ')
      .filter((token) => token !== '');
    const { needed, strength } = medicineWords(tokens, noteWords);
    const matches = inOrder(text, needed, allowed, free);
    const exact = matches.find(
      ([head]) => head !== undefined && strengthAfter(text, head, strength),
    );
    const spans = exact ?? matches[0];
    const head = spans?.[0];
    if (spans && head) {
      found.push({
        name,
        spans: wholeName(text, tokens.join(' '), head) ?? spans,
        head,
        exact: exact !== undefined,
      });
    }
  }
  return found.filter(
    (medicine) =>
      medicine.exact ||
      !found.some((other) => other.exact && other.head.start === medicine.head.start),
  );
}

/**
 * Where the whole folded `name` stands around its found word `head` — so a
 * name with a stop in it ("Vit. C Serum") is one part of the note — or `null`.
 */
function wholeName(text: string, name: string, head: Span): Span[] | null {
  const at = text.lastIndexOf(name, head.start);
  return at !== -1 && at + name.length >= head.end
    ? [{ start: at, end: at + name.length }]
    : null;
}

/** What may stand between two words of one name — "hair growth", "vit. c", "clonix-b". */
const NAME_GAP = /^[ .\-/]{1,2}$/;

/**
 * The next word of a name standing whole right after `previous` (a space or
 * a mark between), where `free` allows — or `undefined`.
 */
function nextWord(
  text: string,
  word: string,
  previous: number,
  free: (span: Span) => boolean,
): Span | undefined {
  for (let start = previous + 1; start <= previous + 2; start += 1) {
    if (!NAME_GAP.test(text.slice(previous, start))) return undefined;
    const span = { start, end: start + word.length };
    if (
      text.startsWith(word, start) &&
      startsWord(text, word, start) &&
      !continues(word, text[span.end]) &&
      free(span)
    ) {
      return span;
    }
  }
  return undefined;
}

/**
 * Every place `words` stand whole in `text`, one right after another — the
 * first where `allowed` accepts it, each later one where `free` allows.
 */
function inOrder(
  text: string,
  words: readonly string[],
  allowed: (span: Span) => boolean,
  free: (span: Span) => boolean,
): Span[][] {
  const [first, ...rest] = words;
  if (first === undefined) return [];
  const all: Span[][] = [];
  for (const start of matchesIn(text, first, true)) {
    const head = { start, end: start + first.length };
    if (!allowed(head)) continue;
    const spans = [head];
    for (const word of rest) {
      const at = nextWord(text, word, spans.at(-1)?.end ?? 0, free);
      if (!at) break;
      spans.push(at);
    }
    if (spans.length === words.length) all.push(spans);
  }
  return all;
}

/** A dictionary's folded words for one key, with where each stands in the note. */
function keyMatches(
  text: string,
  dictionary: SmartNoteDictionary,
  field: SmartNoteField,
  key: string,
  ignored?: ReadonlySet<string>,
): { label: string | null; spans: Span[] } {
  const words =
    (dictionary[field] as Readonly<Record<string, readonly string[]>>)[key] ?? [];
  const spans = words.flatMap((word) => {
    const folded = foldSmartNoteText(word);
    if (ignored?.has(folded)) return [];
    return chipMatchesIn(text, folded).map((start) => ({
      start,
      end: start + folded.length,
    }));
  });
  return { label: words[0] ?? null, spans };
}

/** The folded words of one kind of negation, own and English (less the ignored English). */
function negationWords(
  reading: SmartNoteReading,
  kind: Exclude<keyof SmartNoteNegations, 'particles' | 'joiners'>,
  ignored: ReadonlySet<string>,
): Set<string> {
  const own = (reading.own.negations?.[kind] ?? []).map(foldSmartNoteText);
  const english = (reading.english?.negations?.[kind] ?? [])
    .map(foldSmartNoteText)
    .filter((word) => !ignored.has(word));
  return new Set([...own, ...english].filter((word) => word.trim() !== ''));
}

/**
 * Every single folded word the dictionaries file chips under, and their
 * `stop` and `medicineBefore` words — none of them a medicine's own word.
 */
function dictionaryWords(reading: SmartNoteReading): Set<string> {
  const dictionaries = reading.english ? [reading.own, reading.english] : [reading.own];
  const words = dictionaries.flatMap((dictionary) => [
    ...SMART_NOTE_FIELDS.flatMap((field) =>
      Object.values<readonly string[]>(dictionary[field]).flat(),
    ),
    ...(dictionary.negations?.stop ?? []),
    ...(dictionary.negations?.medicineBefore ?? []),
  ]);
  return new Set(
    words.flatMap((word) =>
      foldSmartNoteText(word)
        .split(' ')
        .filter((token) => token !== ''),
    ),
  );
}

/** `negations` with the chip words they read — the words Japanese / Korean joiners link. */
function withChipWords(
  text: string,
  negations: Omit<NegationSpans, 'words' | 'carry'>,
  words: SpanIndex,
): NegationSpans {
  let carry: Int32Array | undefined;
  const result: NegationSpans = {
    ...negations,
    words,
    carry: () => {
      carry ??= carryOf(text, result);
      return carry;
    },
  };
  return result;
}

/** The chips a note files, where each was named, and every place a chip word stands. */
interface ChipReading {
  chips: { field: SmartNoteField; text: string; span: Span }[];
  /** Where a word filed a chip — the note's parts that are used. */
  affirmed: Span[];
  /** Where any chip word stands, denied or not — never a medicine's. */
  chipWords: Span[];
}

/** One key as a note names it: the chip it files, if any, and where its words stand. */
function readKey(
  layout: NoteLayout,
  found: readonly { label: string | null; spans: Span[] }[],
  negations: NegationSpans,
): { filed: { label: string; span: Span } | null; affirmed: Span[] } {
  let filed: { label: string; span: Span } | null = null;
  const affirmedAll: Span[] = [];
  for (const { label, spans } of found) {
    const affirmed = spans
      .filter((span) => !negated(layout, span, negations))
      .sort((left, right) => left.start - right.start);
    affirmedAll.push(...affirmed);
    if (!filed && label && affirmed[0]) filed = { label, span: affirmed[0] };
  }
  return { filed, affirmed: affirmedAll };
}

/**
 * The chips of one note: per key, the own dictionary's first word where the
 * note names it without denying it, else English's — one chip per text.
 */
function readChips(
  layout: NoteLayout,
  reading: SmartNoteReading,
  ignored: ReadonlySet<string>,
  negations: Omit<NegationSpans, 'words' | 'carry'>,
): ChipReading {
  const { text } = layout;
  const result: ChipReading = { chips: [], affirmed: [], chipWords: [] };
  const keys = SMART_NOTE_FIELDS.flatMap((field) =>
    SMART_NOTE_KEYS[field].map((key) => {
      const found = [keyMatches(text, reading.own, field, key)];
      if (reading.english) {
        found.push(keyMatches(text, reading.english, field, key, ignored));
      }
      return { field, found };
    }),
  );
  result.chipWords = keys.flatMap(({ found }) => found.flatMap(({ spans }) => spans));
  const withWords = withChipWords(text, negations, indexSpans(result.chipWords));
  for (const { field, found } of keys) {
    const { filed, affirmed } = readKey(layout, found, withWords);
    result.affirmed.push(...affirmed);
    const label = filed?.label;
    if (
      filed &&
      !result.chips.some((chip) => chip.field === field && chip.text === label)
    ) {
      result.chips.push({ field, text: filed.label, span: filed.span });
    }
  }
  return result;
}

/**
 * Read a smart note (H:4917) with the UI language's words, then English:
 * each key it names becomes one chip under its list, reading as the
 * matched language's first word — "hair fall 2 months, suggest PRP" →
 * Complaints "Hair fall", Suggested "PRP"; "Haarausfall" → "Haarausfall" —
 * unless every mention is denied ("no itching", bug 93); and each catalogue
 * medicine it names by its own word ("flubolt" → Flubolt 400, bug 100).
 * Each chip and medicine says which part of the note named it, and the
 * parts that named nothing are kept (SW4). Under three letters (two without
 * spaces) it reads nothing.
 */
export function parseSmartNote(
  note: string,
  medicineNames: readonly string[],
  reading: SmartNoteReading,
): SmartNoteFindings {
  const { text, parts } = foldByParts(note);
  const keep = (used: readonly Span[]) => {
    const partIndex = indexSpans(parts);
    const usedParts = new Set(used.flatMap((span) => overlapping(partIndex, span)));
    return parts
      .filter((part) => part.typed !== '' && !usedParts.has(part))
      .map((part) => part.typed)
      .join(', ');
  };
  const trimmed = foldSmartNoteText(note).trim();
  const min = SPACELESS.test(trimmed) ? SMART_NOTE_MIN_SPACELESS : SMART_NOTE_MIN;
  if ([...trimmed].length < min) {
    return { chips: [], medicines: [], medicineSources: [], leftover: keep([]) };
  }
  const sourceAt = (span: Span | undefined) => {
    const named = parts.filter((part) => span && overlaps(part, span));
    const [first] = named;
    const last = named.at(-1);
    return first && last ? note.slice(first.from, last.to).trim() : '';
  };
  const layout = layOut(text);
  const ignored = new Set((reading.own.ignoreEnglish ?? []).map(foldSmartNoteText));
  const pseudo = indexSpans(spansOf(text, negationWords(reading, 'pseudo', ignored)));
  const real = (kind: Parameters<typeof negationWords>[1]) =>
    spansOf(text, negationWords(reading, kind, ignored)).filter(
      (word) =>
        !startingIn(pseudo, word.end - pseudo.longest, word.start).some(
          (phrase) => word.end <= phrase.end,
        ),
    );
  const before = real('before');
  const beforeEnds = new Map<number, number>();
  for (const word of before) {
    beforeEnds.set(word.start, Math.max(beforeEnds.get(word.start) ?? 0, word.end));
  }
  /** An after-negation that starts a longer before one ("free of", "negative for") is that one. */
  const realAfter = (kind: Parameters<typeof negationWords>[1]) =>
    real(kind).filter((word) => (beforeEnds.get(word.start) ?? 0) <= word.end);
  const grammar = reading.own.negations;
  const negations = {
    before: groupSpans(text, before),
    after: groupSpans(text, realAfter('after')),
    adjacent: indexSpans(real('adjacent')),
    adjacentAfter: indexSpans(realAfter('adjacentAfter')),
    answers: indexSpans(real('answers')),
    stop: indexSpans(spansOf(text, negationWords(reading, 'stop', ignored))),
    particles: (grammar?.particles ?? []).map(foldSmartNoteText),
    joiners: (grammar?.joiners ?? []).map(foldSmartNoteText),
  };
  const chips = readChips(layout, reading, ignored, negations);
  const chipWords = indexSpans(chips.chipWords);
  const medicines = findMedicines(
    layout,
    medicineNames,
    dictionaryWords(reading),
    chipWords,
    [
      withChipWords(text, negations, chipWords),
      withChipWords(
        text,
        {
          ...negations,
          before: groupSpans(text, real('medicineBefore')),
          after: groupSpans(text, realAfter('medicineAfter')),
          adjacent: indexSpans([]),
          adjacentAfter: indexSpans([]),
          answers: indexSpans([]),
        },
        chipWords,
      ),
    ],
  );
  return {
    chips: chips.chips.map(({ field, text: label, span }) => ({
      field,
      text: label,
      source: sourceAt(span),
    })),
    medicines: medicines.map(({ name }) => name),
    medicineSources: medicines.map(({ spans }) => sourceAt(spans[0])),
    leftover: keep([...chips.affirmed, ...medicines.flatMap(({ spans }) => spans)]),
  };
}
