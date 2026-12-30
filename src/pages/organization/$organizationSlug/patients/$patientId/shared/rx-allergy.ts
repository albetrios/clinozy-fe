import type { PrescriptionItem } from '@/shared/api/app/app-schema.ts';
import type { RxCatalogMedicine } from '@/shared/api/app/prescriptions-contracts.ts';

/*
 * The allergy guard (feat-prescription-composer KICKOFF §6.5; D8): the
 * patient's own allergy list read against each line's medicine name and the
 * store's composition. A text match on the file's own words — never a
 * clinical database: it warns, and the doctor decides.
 */

/** What the guard reads of a line: the drawer's, a kit's or a saved prescription's. */
export type RxAllergyLine = Pick<PrescriptionItem, 'medicineName' | 'medicineId'>;

/** Words an allergy is written with that name no medicine ("Sulfa drugs", "Allergic to …"). */
const GENERIC_WORDS: ReadonlySet<string> = new Set([
  'allergic',
  'allergies',
  'allergy',
  'antibiotic',
  'antibiotics',
  'class',
  'drug',
  'drugs',
  'group',
  'medication',
  'medications',
  'medicine',
  'medicines',
  'severe',
  'tablet',
  'tablets',
]);

/**
 * Ordinary words an allergy is told with: what the product is, where it goes on, and the words
 * between. "Salicylic acid" must not read every acid, nor "Skin rash with …" every skin cream.
 */
const ORDINARY_WORDS: ReadonlySet<string> = new Set([
  'acid',
  'acids',
  'after',
  'applying',
  'capsule',
  'capsules',
  'containing',
  'contains',
  'cream',
  'creams',
  'drops',
  'during',
  'eating',
  'from',
  'gels',
  'injection',
  'injections',
  'known',
  'liquid',
  'local',
  'lotion',
  'lotions',
  'mild',
  'ointment',
  'ointments',
  'oral',
  'other',
  'powder',
  'product',
  'products',
  'serum',
  'shampoo',
  'skin',
  'soap',
  'soaps',
  'solution',
  'some',
  'spray',
  'suspension',
  'syrup',
  'taking',
  'topical',
  'using',
  'when',
  'with',
]);

/** What the allergy did ("Paracetamol – rash"): words that name no medicine either. */
const REACTION_WORDS: ReadonlySet<string> = new Set([
  'anaphylactic',
  'anaphylaxis',
  'angioedema',
  'blisters',
  'breathlessness',
  'burning',
  'diarrhea',
  'diarrhoea',
  'dizziness',
  'fever',
  'headache',
  'hive',
  'hives',
  'itch',
  'itching',
  'itchy',
  'nausea',
  'rash',
  'rashes',
  'reaction',
  'reactions',
  'redness',
  'swelling',
  'swollen',
  'urticaria',
  'vomiting',
]);

/** Parts of a class name, dashed or spaced, that name nothing alone: "anti-inflammatory", "beta-lactam", "skin-test". */
const LOOSE_PARTS: ReadonlySet<string> = new Set([
  'acting',
  'alpha',
  'anti',
  'based',
  'beta',
  'dose',
  'free',
  'high',
  'induced',
  'inflammatory',
  'lactam',
  'like',
  'long',
  'patch',
  'related',
  'short',
  'skin',
  'steroidal',
  'test',
  'type',
]);

/** The shortest allergy word read as a stem — shorter ones match too much. */
const STEM_MIN = 4;

/**
 * Drug families an allergy names by class or by one member: an allergy word
 * starting with a trigger, or naming a member, reads every member — each a
 * word stem of a name or composition. Generic names in their Indian, British
 * and US spellings; brand names stay out (a text match, not a drug database).
 */
const DRUG_FAMILIES: readonly {
  triggers: readonly string[];
  members: readonly string[];
}[] = [
  {
    // Penicillins (a beta-lactam allergy).
    triggers: ['penicillin', 'penicilin', 'pencillin', 'betalactam'],
    members: [
      'penicillin',
      'amoxicillin',
      'amoxycillin',
      'amoxiclav',
      'amoxyclav',
      'ampicillin',
      'azlocillin',
      'bacampicillin',
      'benzylpenicillin',
      'carbenicillin',
      'cloxacillin',
      'dicloxacillin',
      'flucloxacillin',
      'fluampicil',
      'mecillinam',
      'meticillin',
      'methicillin',
      'mezlocillin',
      'nafcillin',
      'oxacillin',
      'phenoxymethylpenicillin',
      'piperacillin',
      'pivampicillin',
      'pivmecillinam',
      'sultamicillin',
      'temocillin',
      'ticarcillin',
    ],
  },
  {
    // Sulfonamides — co-trimoxazole holds one; "sulfa" does not start sulfisoxazole.
    triggers: ['sulfa', 'sulpha', 'sulfonamide', 'sulphonamide'],
    members: [
      'sulfa',
      'sulpha',
      'sulfonamide',
      'sulphonamide',
      'sulfisoxazole',
      'sulphisoxazole',
      'cotrimoxazole',
      'trimoxazole',
    ],
  },
  {
    // Sulfate salts — no sulfonamides (`SULFATE`), but one another's spellings.
    triggers: ['sulfate', 'sulphate'],
    members: ['sulfate', 'sulphate'],
  },
  {
    // Cephalosporins.
    triggers: ['cephalosporin'],
    members: ['cef', 'ceph', 'kefa'],
  },
  {
    // Tetracyclines.
    triggers: ['tetracycline'],
    members: [
      'tetracycline',
      'doxycycline',
      'minocycline',
      'oxytetracycline',
      'chlortetracycline',
      'demeclocycline',
      'eravacycline',
      'limecycline',
      'lymecycline',
      'metacycline',
      'methacycline',
      'omadacycline',
      'sarecycline',
      'tigecycline',
    ],
  },
  {
    // Non-steroidal anti-inflammatory drugs.
    triggers: ['nsaid', 'nonsteroidal'],
    members: [
      'aceclofenac',
      'acetylsalicylic',
      'aspirin',
      'bromfenac',
      'celecoxib',
      'dexibuprofen',
      'dexketoprofen',
      'diclofenac',
      'etodolac',
      'etoricoxib',
      'fenoprofen',
      'flurbiprofen',
      'ibuprofen',
      'indomethacin',
      'indometacin',
      'ketoprofen',
      'ketorolac',
      'lornoxicam',
      'loxoprofen',
      'mefenamic',
      'meloxicam',
      'nabumetone',
      'naproxen',
      'nepafenac',
      'nimesulide',
      'parecoxib',
      'piroxicam',
      'sulindac',
      'tenoxicam',
      'tolfenamic',
      'valdecoxib',
      'zaltoprofen',
    ],
  },
];

/**
 * Lower-cased letter runs, without the hyphens at their ends: "Sulfamethoxazole 800 mg +
 * Trimethoprim" → its words. Only a plain hyphen joins — a longer dash separates two words
 * ("Paracetamol–rash").
 */
function wordsOf(text: string): string[] {
  const runs = text.toLowerCase().match(/[\p{L}-]+/gu) ?? [];
  return runs.map(trimHyphens).filter((word) => word !== '');
}

/** A word without the hyphens at its ends ("-lactam-" → "lactam"). */
function trimHyphens(word: string): string {
  let start = 0;
  let end = word.length;
  while (start < end && word.charAt(start) === '-') start += 1;
  while (end > start && word.charAt(end - 1) === '-') end -= 1;
  return word.slice(start, end);
}

/**
 * What a text's dashed words read besides themselves, whichever dash they are typed with: each
 * without its dashes ("co-trimoxazole" → "cotrimoxazole") and its parts ("co-amoxiclav" →
 * "amoxiclav") — the short parts match too much.
 */
function dashedReadings(text: string): { joined: string[]; parts: string[] } {
  const dashed = wordsOf(text.replace(/\p{Pd}/gu, '-')).filter((word) =>
    word.includes('-'),
  );
  return {
    joined: dashed.map((word) => word.replaceAll('-', '')),
    parts: dashed.flatMap((word) =>
      word.split('-').filter((part) => part.length >= STEM_MIN),
    ),
  };
}

/** A salt, not a sulfonamide: "neomycin sulfate", "zinc sulphates". */
const SULFATE = /^sul(?:f|ph)ates?$/;
/** A dashed word joined onto one: "sulfate-free" → "sulfatefree". */
const SULFATE_START = /^sul(?:f|ph)ate/;

/** Whether a word starts with a stem — "sulfa" is not read in "sulfate", nor a sulfate in "sulfa-test". */
function startsWithStem(word: string, stem: string): boolean {
  if (SULFATE.test(stem)) return SULFATE.test(word) && word.startsWith(stem);
  return word.startsWith(stem) && (!SULFATE_START.test(word) || SULFATE_START.test(stem));
}

/** Whether an allergy's word may name what the patient must not take. */
const namesAllergen = (word: string): boolean =>
  word.length >= STEM_MIN &&
  !GENERIC_WORDS.has(word) &&
  !ORDINARY_WORDS.has(word) &&
  !REACTION_WORDS.has(word) &&
  !LOOSE_PARTS.has(word);

/**
 * Classes as people write them, spaced, dashed or as one word, and what each reads as. Sulphur is
 * how the sulfa drugs are called in the clinics here (PF25), so it reads them besides itself —
 * not the gas (sulphur dioxide). A steroidal anti-inflammatory is no NSAID.
 */
const WRITTEN_CLASSES: readonly { written: RegExp; reads: readonly string[] }[] = [
  { written: /\bbeta[\s-]*lactams?\b/, reads: ['betalactam'] },
  { written: /\bnon[\s-]*steroid(?:al)?s?\b/, reads: ['nsaid'] },
  { written: /\banti[\s-]*inflammator(?:y|ies)\b/, reads: ['nsaid'] },
  { written: /\bpen[\s-]*(?:vk?|g)\b/, reads: ['penicillin'] },
  {
    written: /\bsul(?:f|ph)ur\b(?![\s-]*dioxide)/,
    reads: ['sulfa', 'sulfur', 'sulphur'],
  },
];

/** "Steroidal anti-inflammatory", not "non-steroidal …". */
const STEROIDAL =
  /^(?!.*\bnon[\s-]*steroid).*\bsteroid(?:al)?s?[\s-]+anti[\s-]*inflammator(?:y|ies)\b/;

/** What an allergy's class names read as ({@link WRITTEN_CLASSES}). */
function classReadings(allergy: string): string[] {
  const text = allergy
    .toLowerCase()
    .replace(/\p{Pd}/gu, '-')
    .replace(STEROIDAL, '');
  return WRITTEN_CLASSES.flatMap(({ written, reads }) =>
    written.test(text) ? reads : [],
  );
}

/**
 * The stems one allergy reads: its classes as people write them, its own words, a dashed word's parts too
 * ("paracetamol-rash" → "paracetamol") but for the loose ones — "anti-inflammatory"
 * must not read every "anti…" — and every member of a family one of them names.
 */
export function allergyStems(allergy: string): string[] {
  const { joined, parts } = dashedReadings(allergy);
  const own = [
    ...classReadings(allergy),
    ...wordsOf(allergy),
    ...joined,
    ...parts,
  ].filter(namesAllergen);
  const stems = new Set(own);
  for (const word of own) {
    for (const family of DRUG_FAMILIES) {
      const named = [...family.triggers, ...family.members].some((stem) =>
        startsWithStem(word, stem),
      );
      if (named) for (const member of family.members) stems.add(member);
    }
  }
  return [...stems];
}

/** One line the guard names: its medicine and the allergies it matches. */
export interface RxAllergyMatch {
  /** The line's place in the form's `items`. */
  index: number;
  medicineName: string;
  allergies: string[];
}

/** Whether one of the words starts with one of the stems. */
function holdsStem(words: readonly string[], stems: readonly string[]): boolean {
  return stems.some((stem) => words.some((word) => startsWithStem(word, stem)));
}

/** The text a line is read by: its name, and the store's composition when the store has it. */
function lineText(line: RxAllergyLine, catalog: readonly RxCatalogMedicine[]): string {
  const name = line.medicineName.trim().toLowerCase();
  const known =
    catalog.find(
      (medicine) => line.medicineId !== null && medicine.medicineId === line.medicineId,
    ) ?? catalog.find((medicine) => medicine.name.toLowerCase() === name);
  return [line.medicineName, known?.composition ?? ''].join(' ');
}

/**
 * The lines whose medicine name or composition holds a stem of one of the
 * patient's allergies (`allergyStems`) — each line once, with every allergy
 * it matches, in the form's order. None without allergies.
 */
export function rxAllergyMatches(
  lines: readonly RxAllergyLine[],
  catalog: readonly RxCatalogMedicine[],
  allergies: readonly string[] | null,
): RxAllergyMatch[] {
  if (!allergies || allergies.length === 0) return [];
  const read = allergies
    .map((allergy) => ({ allergy, stems: allergyStems(allergy) }))
    .filter((entry) => entry.stems.length > 0);
  const matches: RxAllergyMatch[] = [];
  lines.forEach((line, index) => {
    if (line.medicineName.trim() === '') return;
    const text = lineText(line, catalog);
    const { joined, parts } = dashedReadings(text);
    const words = [...wordsOf(text), ...joined, ...parts];
    const hit = read
      .filter((entry) => holdsStem(words, entry.stems))
      .map((entry) => entry.allergy);
    if (hit.length > 0)
      matches.push({ index, medicineName: line.medicineName.trim(), allergies: hit });
  });
  return matches;
}
