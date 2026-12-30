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
    triggers: ['penicillin', 'betalactam'],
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
 * Lower-cased letter runs, any dash as "-", without the dashes at their ends:
 * "Sulfamethoxazole 800 mg + Trimethoprim" → its words.
 */
function wordsOf(text: string): string[] {
  const runs =
    text
      .toLowerCase()
      .replace(/\p{Pd}/gu, '-')
      .match(/[\p{L}-]+/gu) ?? [];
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

/** A word as written and with its dashes left out ("co-trimoxazole", "cotrimoxazole"). */
const spellingsOf = (word: string): string[] =>
  word.includes('-') ? [word, word.replaceAll('-', '')] : [word];

/** A dashed name's parts ("co-amoxiclav" → "amoxiclav") — the short ones match too much. */
const partsOf = (word: string): string[] =>
  word.includes('-') ? word.split('-').filter((part) => part.length >= STEM_MIN) : [];

/** A salt, not a sulfonamide: "neomycin sulfate", "zinc sulphate". */
const SULFATE = /^sul(?:f|ph)ates?$/;

/** Whether a word starts with a stem — "sulfa" is not read in "sulfate". */
const startsWithStem = (word: string, stem: string): boolean =>
  word.startsWith(stem) && (!SULFATE.test(word) || SULFATE.test(stem));

/**
 * The stems one allergy reads: its own words, and every member of a family it
 * names. A dashed word's part names a family ("co-amoxiclav") but is no stem of
 * its own: "anti-inflammatory" must not read every "anti…".
 */
export function allergyStems(allergy: string): string[] {
  const own = wordsOf(allergy).filter(
    (word) => word.length >= STEM_MIN && !GENERIC_WORDS.has(word),
  );
  const stems = new Set(own.flatMap(spellingsOf));
  for (const word of own.flatMap((entry) => [...spellingsOf(entry), ...partsOf(entry)])) {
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
    const words = wordsOf(lineText(line, catalog)).flatMap((word) => [
      ...spellingsOf(word),
      ...partsOf(word),
    ]);
    const hit = read
      .filter((entry) => holdsStem(words, entry.stems))
      .map((entry) => entry.allergy);
    if (hit.length > 0)
      matches.push({ index, medicineName: line.medicineName.trim(), allergies: hit });
  });
  return matches;
}
