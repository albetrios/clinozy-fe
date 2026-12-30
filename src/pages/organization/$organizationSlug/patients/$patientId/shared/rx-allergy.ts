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
 * Ordinary words an allergy is told with. "Salicylic acid" must not read every acid, nor "Skin
 * rash with …" every skin cream.
 */
const ORDINARY_WORDS: ReadonlySet<string> = new Set([
  'acid',
  'acids',
  'after',
  'applying',
  'chemical',
  'chemicals',
  'containing',
  'contains',
  'during',
  'eating',
  'from',
  'known',
  'local',
  'mild',
  'oral',
  'other',
  'product',
  'products',
  'skin',
  'some',
  'taking',
  'topical',
  'using',
  'when',
  'with',
]);

/**
 * What a product is, and what it is for, in the singular: ordinary words too ("Urea cream" is about
 * urea) — but read when the allergy says nothing else, and then all of them together ("Soap", "Face
 * wash").
 */
const PRODUCT_WORDS: ReadonlySet<string> = new Set([
  'acne',
  'body',
  'capsule',
  'cream',
  'drop',
  'ear',
  'eye',
  'face',
  'facial',
  'feet',
  'foot',
  'gel',
  'hair',
  'hand',
  'injection',
  'lip',
  'liquid',
  'lotion',
  'mask',
  'nail',
  'oil',
  'ointment',
  'peel',
  'powder',
  'scalp',
  'serum',
  'shampoo',
  'soap',
  'solution',
  'spray',
  'suspension',
  'syrup',
  'wash',
]);

/** The {@link PRODUCT_WORDS} word a word is, its plural too ("soaps", "washes"); null for any other. */
const productWordOf = (word: string): string | null =>
  [word, word.replace(/s$/, ''), word.replace(/es$/, '')].find((one) =>
    PRODUCT_WORDS.has(one),
  ) ?? null;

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
  'hydroxy',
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

/** Shorter words that do name an allergen — read whole, never as a stem ("tar" is not "tartrate"). */
const SHORT_WORDS: ReadonlySet<string> = new Set(['aha', 'dye', 'tar']);

/** A {@link SHORT_WORDS} word without its final "s"; any other word as it is. */
const shortWordOf = (word: string): string =>
  word.endsWith('s') && SHORT_WORDS.has(word.slice(0, -1)) ? word.slice(0, -1) : word;

/** Long enough to read, or one of the {@link SHORT_WORDS}. */
const isReadable = (word: string): boolean =>
  word.length >= STEM_MIN || SHORT_WORDS.has(word);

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
      word.split('-').filter((part) => isReadable(shortWordOf(part))),
    ),
  };
}

/** A salt, not a sulfonamide: "neomycin sulfate", "zinc sulphates". */
const SULFATE = /^sul(?:f|ph)ates?$/;
/** A dashed word joined onto one: "sulfate-free" → "sulfatefree". */
const SULFATE_START = /^sul(?:f|ph)ate/;

/** Whether a word starts with a stem — "sulfa" is not read in "sulfate", nor a sulfate in "sulfa-test". */
function startsWithStem(word: string, stem: string): boolean {
  if (SHORT_WORDS.has(stem)) return shortWordOf(word) === stem;
  // "Gel" and "oil" are not "gelatin" and "oily"; the short family stems ("cef") do start words
  if (stem.length < STEM_MIN && PRODUCT_WORDS.has(stem)) {
    return productWordOf(word) === stem;
  }
  if (SULFATE.test(stem)) return SULFATE.test(word) && word.startsWith(stem);
  return word.startsWith(stem) && (!SULFATE_START.test(word) || SULFATE_START.test(stem));
}

/** Whether an allergy's word may name what the patient must not take. */
const namesAllergen = (word: string): boolean =>
  isReadable(word) &&
  !GENERIC_WORDS.has(word) &&
  !ORDINARY_WORDS.has(word) &&
  productWordOf(word) === null &&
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
    written: /\bsul(?:f|ph)urs?\b(?![\s-]*dioxide)/,
    reads: ['sulfa', 'sulfur', 'sulphur'],
  },
  {
    // The fruit acids of the peels — not citric and tartaric, which salts and syrups hold.
    written: /\balpha[\s-]*hydroxy|\bahas?\b|\bfruit[\s-]*acids?\b/,
    reads: ['aha', 'glycolic', 'lactic', 'mandelic', 'malic'],
  },
  // "Hydroxy" reads nothing alone, so the other peel acid by its class too.
  { written: /\bbeta[\s-]*hydroxy|\bbhas?\b/, reads: ['salicylic'] },
];

/** "Steroidal anti-inflammatory", not "non-steroidal …". */
const STEROIDAL =
  /^(?!.*\bnon[\s-]*steroid).*\bsteroid(?:al)?s?[\s-]+anti[\s-]*inflammator(?:y|ies)\b/;

/**
 * A text as the guard reads it: the Greek letters in words, "hydroxy" with the word it belongs to
 * ("Hydroxy urea" is no urea; "hydroxy acid" is a class), and the lactic acid bacillus, no acid.
 */
function readText(text: string): string {
  return text
    .toLowerCase()
    .replaceAll('α', 'alpha')
    .replaceAll('β', 'beta')
    .replace(/\bhydroxy[\s-]+(?!acids?\b)(?=\p{L})/gu, 'hydroxy')
    .replace(/\blactic[\s-]+acid[\s-]+bacill(?:us|i)\b/g, 'lactobacillus');
}

/** What an allergy's class names read as ({@link WRITTEN_CLASSES}). */
function classReadings(allergy: string): string[] {
  const text = allergy.replace(/\p{Pd}/gu, '-').replace(STEROIDAL, '');
  return WRITTEN_CLASSES.flatMap(({ written, reads }) =>
    written.test(text) ? reads : [],
  );
}

/** What one allergy is read by, and whether a medicine must hold all of it or any. */
interface AllergyReading {
  stems: string[];
  holdsAll: boolean;
}

/**
 * How one allergy is read: its classes as people write them, its own words, a dashed word's parts
 * too ("paracetamol-rash" → "paracetamol") but for the loose ones — "anti-inflammatory" must not
 * read every "anti…" — and every member of a family one of them names. When nothing of it names an
 * allergen, the product it is about ("Soap"): all its words, so "Face cream" is not every cream.
 */
function readAllergy(allergy: string): AllergyReading {
  const text = readText(allergy);
  const { joined, parts } = dashedReadings(text);
  const words = [...wordsOf(text), ...joined, ...parts].map(shortWordOf);
  const own = [...classReadings(text), ...words.filter(namesAllergen)];
  if (own.length === 0) {
    const products = words.flatMap((word) => productWordOf(word) ?? []);
    // "Gel" or "Oil" alone says too little
    const saysEnough = products.some((word) => word.length >= STEM_MIN);
    return { stems: saysEnough ? [...new Set(products)] : [], holdsAll: true };
  }
  const stems = new Set(own);
  for (const word of own) {
    for (const family of DRUG_FAMILIES) {
      const isNamed = [...family.triggers, ...family.members].some((stem) =>
        startsWithStem(word, stem),
      );
      if (isNamed) for (const member of family.members) stems.add(member);
    }
  }
  return { stems: [...stems], holdsAll: false };
}

/** The stems one allergy is read by. */
export const allergyStems = (allergy: string): string[] => readAllergy(allergy).stems;

/** One line the guard names: its medicine and the allergies it matches. */
export interface RxAllergyMatch {
  /** The line's place in the form's `items`. */
  index: number;
  medicineName: string;
  allergies: string[];
}

/** Whether a medicine's words hold what an allergy is read by: one of its stems, or all of them. */
function holdsAllergy(
  words: readonly string[],
  { stems, holdsAll }: AllergyReading,
): boolean {
  const isHeld = (stem: string) => words.some((word) => startsWithStem(word, stem));
  return holdsAll ? stems.every(isHeld) : stems.some(isHeld);
}

/** "Dye-free lotion", "tar free": the short word is what the product does not hold. */
const SHORT_WORD_FREE = /\b(?:aha|dye|tar)s?[\s-]+free\b/giu;

/** The text a line is read by: its name, and the store's composition when the store has it. */
function lineText(line: RxAllergyLine, catalog: readonly RxCatalogMedicine[]): string {
  const name = line.medicineName.trim().toLowerCase();
  const known =
    catalog.find(
      (medicine) => line.medicineId !== null && medicine.medicineId === line.medicineId,
    ) ?? catalog.find((medicine) => medicine.name.toLowerCase() === name);
  return [line.medicineName, known?.composition ?? '']
    .join(' ')
    .replace(SHORT_WORD_FREE, ' ');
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
    .map((allergy) => ({ allergy, reading: readAllergy(allergy) }))
    .filter((entry) => entry.reading.stems.length > 0);
  const matches: RxAllergyMatch[] = [];
  lines.forEach((line, index) => {
    if (line.medicineName.trim() === '') return;
    const text = readText(lineText(line, catalog));
    const { joined, parts } = dashedReadings(text);
    const words = [...wordsOf(text), ...joined, ...parts];
    const hit = read
      .filter((entry) => holdsAllergy(words, entry.reading))
      .map((entry) => entry.allergy);
    if (hit.length > 0)
      matches.push({ index, medicineName: line.medicineName.trim(), allergies: hit });
  });
  return matches;
}
