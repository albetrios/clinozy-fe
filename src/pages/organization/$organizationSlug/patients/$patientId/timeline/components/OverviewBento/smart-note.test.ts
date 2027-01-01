import { describe, expect, it } from 'vitest';

import { I18N_LOCALES, type I18nLocale } from '@/lib/i18n/locales.ts';
import ar from '@/locales/ar/patient-file.json';
import de from '@/locales/de/patient-file.json';
import en from '@/locales/en/patient-file.json';
import es from '@/locales/es/patient-file.json';
import fr from '@/locales/fr/patient-file.json';
import hi from '@/locales/hi/patient-file.json';
import italian from '@/locales/it/patient-file.json';
import ja from '@/locales/ja/patient-file.json';
import ko from '@/locales/ko/patient-file.json';
import pt from '@/locales/pt/patient-file.json';
import zh from '@/locales/zh/patient-file.json';

import {
  foldSmartNoteText,
  loadSmartNoteReading,
  parseSmartNote,
  SMART_NOTE_KEYS,
} from './smart-note.ts';

const CATALOG = ['Flubolt 400', 'Clonix-B Lotion', 'Minoxidil 5% Solution'];

/** Each locale's placeholder example (`timeline.clinical.smartExample`). */
const EXAMPLES: Readonly<Record<I18nLocale, string>> = {
  ar: ar.timeline.clinical.smartExample,
  de: de.timeline.clinical.smartExample,
  en: en.timeline.clinical.smartExample,
  es: es.timeline.clinical.smartExample,
  fr: fr.timeline.clinical.smartExample,
  hi: hi.timeline.clinical.smartExample,
  it: italian.timeline.clinical.smartExample,
  ja: ja.timeline.clinical.smartExample,
  ko: ko.timeline.clinical.smartExample,
  pt: pt.timeline.clinical.smartExample,
  zh: zh.timeline.clinical.smartExample,
};

/** The chips a note files under `locale`, as `[field, text]` pairs. */
async function chipsOf(locale: I18nLocale, note: string) {
  const { chips } = parseSmartNote(note, [], await loadSmartNoteReading(locale));
  return chips.map(({ field, text }) => [field, text]);
}

describe('parseSmartNote (H:4917)', () => {
  it('files the words it knows under their lists, as the dictionary writes them', async () => {
    const reading = await loadSmartNoteReading('en');
    expect(reading.english).toBeUndefined();
    expect(parseSmartNote('hair fall 2 months, suggest PRP', CATALOG, reading)).toEqual({
      chips: [
        { field: 'complaints', text: 'Hair fall', source: 'hair fall 2 months' },
        { field: 'treatmentSuggestions', text: 'PRP', source: 'suggest PRP' },
      ],
      medicines: [],
      medicineSources: [],
      leftover: '',
    });
  });

  it('reads any case — a diagnosis too', async () => {
    expect(await chipsOf('en', 'MELASMA on both cheeks')).toEqual([
      ['diagnosis', 'Melasma'],
    ]);
  });

  it('names each medicine of the catalogue whose first word the note holds', async () => {
    const reading = await loadSmartNoteReading('en');
    expect(
      parseSmartNote('start flubolt and clonix-b at night', [...CATALOG, ' '], reading)
        .medicines,
    ).toEqual(['Flubolt 400', 'Clonix-B Lotion']);
  });

  it('reads nothing under three letters — two in a script without spaces', async () => {
    const english = await loadSmartNoteReading('en');
    expect(parseSmartNote(' ta ', CATALOG, english)).toEqual({
      chips: [],
      medicines: [],
      medicineSources: [],
      leftover: 'ta',
    });
    expect(await chipsOf('zh', '脱发')).toEqual([['complaints', '脱发']]);
    expect(await chipsOf('ko', '탈모')).toEqual([['complaints', '탈모']]);
  });

  it('keeps a short word to itself: "important" is no tan, "tan" is', async () => {
    expect(await chipsOf('en', 'important: constant itching')).toEqual([
      ['complaints', 'Itching'],
    ]);
    expect(await chipsOf('en', 'tan on both arms')).toEqual([['complaints', 'Tan']]);
    expect(await chipsOf('en', 'hyperpigmentation since spring')).toEqual([
      ['complaints', 'Pigmentation'],
    ]);
  });

  it('never files under Later (H:4918)', () => {
    expect(Object.keys(SMART_NOTE_KEYS)).toEqual([
      'complaints',
      'diagnosis',
      'treatmentSuggestions',
    ]);
  });
});

describe('the smart note in every language (L-64)', () => {
  it.each(I18N_LOCALES)(
    '%s: the placeholder’s example reads as it says',
    async (locale) => {
      const chips = await chipsOf(locale, EXAMPLES[locale]);
      expect(chips.map(([field]) => field)).toEqual([
        'complaints',
        'treatmentSuggestions',
      ]);
      expect(chips[1]).toEqual(['treatmentSuggestions', 'PRP']);
    },
  );

  it.each(I18N_LOCALES)('%s: names every key, each with words', async (locale) => {
    const { own } = await loadSmartNoteReading(locale);
    for (const [field, keys] of Object.entries(SMART_NOTE_KEYS)) {
      const words = own[field as keyof typeof SMART_NOTE_KEYS] as Record<
        string,
        readonly string[]
      >;
      expect(Object.keys(words)).toEqual([...keys]);
      for (const key of keys) expect(words[key]?.[0]?.trim()).toBeTruthy();
    }
  });

  it.each(I18N_LOCALES)('%s: still reads English', async (locale) => {
    const chips = await chipsOf(locale, 'hair fall, melasma');
    expect(chips.map(([field]) => field)).toEqual(['complaints', 'diagnosis']);
  });

  it('en: Hair fall, Itching and PRP', async () => {
    expect(await chipsOf('en', 'Itching scalp, hair fall — PRP next week')).toEqual([
      ['complaints', 'Hair fall'],
      ['complaints', 'Itching'],
      ['treatmentSuggestions', 'PRP'],
    ]);
  });

  it('de: German words, umlauts or not, and English beside them', async () => {
    expect(
      await chipsOf(
        'de',
        'Akne und Juckreiz, V. a. seborrhoische Dermatitis, Peeling empfohlen',
      ),
    ).toEqual([
      ['complaints', 'Juckreiz'],
      ['complaints', 'Akne'],
      ['diagnosis', 'Dermatitis'],
      ['diagnosis', 'Seborrhoisch'],
      ['treatmentSuggestions', 'Peeling'],
    ]);
    expect(await chipsOf('de', 'ROTUNG an den Wangen, trockene Haut')).toEqual([
      ['complaints', 'Rötung'],
      ['complaints', 'Trockenheit'],
    ]);
    expect(await chipsOf('de', 'acne seit Jahren')).toEqual([['complaints', 'Acne']]);
  });

  it('hi: Hindi words, a left-out nukta, and a short word kept to itself', async () => {
    expect(await chipsOf('hi', 'चेहरे पर मुंहासे और खुजली, केमिकल पील की सलाह')).toEqual([
      ['complaints', 'खुजली'],
      ['complaints', 'मुंहासे'],
      ['treatmentSuggestions', 'पील'],
    ]);
    expect(await chipsOf('hi', 'बाल झडना जारी')).toEqual([['complaints', 'बाल झड़ना']]);
    expect(await chipsOf('hi', 'वह बहुत हमदर्द हैं')).toEqual([]);
    expect(await chipsOf('hi', 'सिर में दर्द')).toEqual([['complaints', 'दर्द']]);
  });

  it('ja: found anywhere, a Latin term before a particle too', async () => {
    expect(await chipsOf('ja', '頬に肝斑とシミ、ピーリングを提案')).toEqual([
      ['complaints', 'シミ'],
      ['diagnosis', '肝斑'],
      ['treatmentSuggestions', 'ピーリング'],
    ]);
    expect(await chipsOf('ja', 'ＰＲＰを提案')).toEqual([
      ['treatmentSuggestions', 'PRP'],
    ]);
  });

  it('ar: Arabic words with their article, marks and hamza folded', async () => {
    expect(
      await chipsOf('ar', 'حكة شديدة وقشرة في فروة الرأس، التهاب الجلد الزهمي'),
    ).toEqual([
      ['complaints', 'حكة'],
      ['complaints', 'قشرة'],
      ['diagnosis', 'التهاب الجلد'],
      ['diagnosis', 'زهمي'],
    ]);
    expect(await chipsOf('ar', 'المريض يشكو من الم في الوجه')).toEqual([
      ['complaints', 'ألم'],
    ]);
    expect(await chipsOf('ar', 'المريض بخير')).toEqual([]);
    expect(await chipsOf('ar', 'يُنصح بالليزر')).toEqual([
      ['treatmentSuggestions', 'ليزر'],
    ]);
  });

  it('es: English "tan" is not read — it is Spanish for "so"', async () => {
    expect(await chipsOf('es', 'no es tan grave, picor leve')).toEqual([
      ['complaints', 'Picazón'],
    ]);
  });

  it('zh and ko: their own words, found inside longer ones', async () => {
    expect(await chipsOf('zh', '面部黄褐斑，建议激光')).toEqual([
      ['diagnosis', '黄褐斑'],
      ['treatmentSuggestions', '激光'],
    ]);
    expect(await chipsOf('ko', '여드름이 심하고 가려움, 필링 권유')).toEqual([
      ['complaints', '가려움'],
      ['complaints', '여드름'],
      ['treatmentSuggestions', '필링'],
    ]);
  });
});

/** The catalogue with a name made only of everyday words (bug 100). */
const WIDER_CATALOG = [...CATALOG, 'Hair Growth Serum', 'Isotretinoin 20 mg', 'Doxy 100'];

describe('a word the note says is absent files nothing (bug 93)', () => {
  it('en: no, not, denies — to the end of the clause, "and" included', async () => {
    expect(
      await chipsOf('en', 'No itching, no redness, denies pain. Not melasma'),
    ).toEqual([]);
    expect(await chipsOf('en', 'no itching and redness')).toEqual([]);
    expect(await chipsOf('en', 'itching nil, acne absent')).toEqual([]);
  });

  it('en: "but" ends the negation, and a later clause is read', async () => {
    expect(await chipsOf('en', 'No itching but redness')).toEqual([
      ['complaints', 'Redness'],
    ]);
    expect(await chipsOf('en', 'denies pain but acne')).toEqual([['complaints', 'Acne']]);
    expect(await chipsOf('en', 'no pain, itching on scalp')).toEqual([
      ['complaints', 'Itching'],
    ]);
  });

  it('a word named once with and once without a negation is still filed', async () => {
    expect(await chipsOf('en', 'no itching last week, itching today')).toEqual([
      ['complaints', 'Itching'],
    ]);
  });

  it('a negated medicine opens nothing', async () => {
    const reading = await loadSmartNoteReading('en');
    expect(parseSmartNote('no isotretinoin', WIDER_CATALOG, reading).medicines).toEqual(
      [],
    );
    expect(
      parseSmartNote('stop doxy? no, continue doxy', WIDER_CATALOG, reading).medicines,
    ).toEqual(['Doxy 100']);
  });

  it.each([
    ['es', 'sin picor, niega dolor, ningún acné'],
    ['fr', 'pas de démangeaisons, sans douleur, aucune rougeur'],
    ['de', 'kein Juckreiz, keine Schmerzen, ohne Rötung'],
    ['it', 'nessun prurito, senza dolore, non acne'],
    ['pt', 'sem coceira, nega dor, não acne'],
    ['ar', 'لا يوجد حكة، بدون ألم، ولا احمرار'],
    ['hi', 'खुजली नहीं, बिना दर्द'],
    ['ja', 'かゆみなし、痛みはありません'],
    ['ko', '가려움 없음, 통증 없습니다'],
    ['zh', '无瘙痒，否认疼痛，没有脱发'],
  ] as const)('%s: its own negations', async (locale, note) => {
    expect(await chipsOf(locale, note)).toEqual([]);
  });

  it('negations still leave the rest: "no es tan grave, picor leve"', async () => {
    expect(await chipsOf('es', 'no es tan grave, picor leve')).toEqual([
      ['complaints', 'Picazón'],
    ]);
    expect(await chipsOf('de', 'kein Juckreiz, aber Rötung')).toEqual([
      ['complaints', 'Rötung'],
    ]);
  });

  it('pt: "no" is "in the", not a negation', async () => {
    expect(await chipsOf('pt', 'dor no rosto')).toEqual([['complaints', 'Dor']]);
    expect(await chipsOf('pt', 'dor no rosto e coceira no couro cabeludo')).toEqual([
      ['complaints', 'Coceira'],
      ['complaints', 'Dor'],
    ]);
  });

  it.each(I18N_LOCALES)('%s: defines its negations', async (locale) => {
    const { own } = await loadSmartNoteReading(locale);
    const words = [...(own.negations?.before ?? []), ...(own.negations?.after ?? [])];
    expect(words.length).toBeGreaterThan(0);
    expect(own.negations?.stop?.length).toBeGreaterThan(0);
  });
});

describe('a medicine needs its own name, not everyday words (bug 100)', () => {
  it('"hair fall" is a complaint, not Hair Growth Serum', async () => {
    const reading = await loadSmartNoteReading('en');
    const found = parseSmartNote(
      'hair fall 2 months, suggest PRP',
      WIDER_CATALOG,
      reading,
    );
    expect(found.chips.map(({ text }) => text)).toEqual(['Hair fall', 'PRP']);
    expect(found.medicines).toEqual([]);
  });

  it('a name of everyday words needs all of them, in order', async () => {
    const reading = await loadSmartNoteReading('en');
    expect(
      parseSmartNote('hair growth serum at night', WIDER_CATALOG, reading).medicines,
    ).toEqual(['Hair Growth Serum']);
    expect(
      parseSmartNote('serum for hair growth', WIDER_CATALOG, reading).medicines,
    ).toEqual([]);
  });

  it('a name is found by its own word, whole, doses left out', async () => {
    const reading = await loadSmartNoteReading('en');
    expect(parseSmartNote('flubolt', WIDER_CATALOG, reading).medicines).toEqual([
      'Flubolt 400',
    ]);
    expect(
      parseSmartNote('start isotretinoin 20 and doxy', WIDER_CATALOG, reading).medicines,
    ).toEqual(['Isotretinoin 20 mg', 'Doxy 100']);
    expect(parseSmartNote('doxycycline 100', WIDER_CATALOG, reading).medicines).toEqual(
      [],
    );
  });
});

describe('Arabic joined prefixes (bug 103)', () => {
  it('"and pain", "and itching" are read', async () => {
    const three = [
      ['complaints', 'حكة'],
      ['complaints', 'احمرار'],
      ['complaints', 'ألم'],
    ];
    expect(await chipsOf('ar', 'احمرار وألم وحكة')).toEqual(three);
    expect(await chipsOf('ar', 'احمرار، وألم، وحكة')).toEqual(three);
    expect(await chipsOf('ar', 'وحكة')).toEqual([['complaints', 'حكة']]);
    expect(await chipsOf('ar', 'يُنصح بالليزر')).toEqual([
      ['treatmentSuggestions', 'ليزر'],
    ]);
    expect(await chipsOf('ar', 'المريض بخير')).toEqual([]);
    expect(await chipsOf('ar', 'سالم بخير')).toEqual([]);
  });
});

describe('what the note keeps and where each chip came from (bug 102)', () => {
  it('keeps the parts that filed nothing', async () => {
    const reading = await loadSmartNoteReading('en');
    const found = parseSmartNote(
      'hair fall 2 months, suggest PRP, BP 130/80',
      WIDER_CATALOG,
      reading,
    );
    expect(found.leftover).toBe('BP 130/80');
    expect(found.chips.map(({ source }) => source)).toEqual([
      'hair fall 2 months',
      'suggest PRP',
    ]);
  });

  it('a negated part stays, and a medicine says where it was named', async () => {
    const reading = await loadSmartNoteReading('en');
    const found = parseSmartNote(
      'no itching; start flubolt.\nBP ok',
      WIDER_CATALOG,
      reading,
    );
    expect(found.chips).toEqual([]);
    expect(found.medicines).toEqual(['Flubolt 400']);
    expect(found.medicineSources).toEqual(['start flubolt']);
    expect(found.leftover).toBe('no itching, BP ok');
  });

  it('a name with a stop in it stays one part', async () => {
    const found = parseSmartNote(
      'vit. c serum daily, BP ok',
      ['Vit. C Serum'],
      await loadSmartNoteReading('en'),
    );
    expect(found.medicines).toEqual(['Vit. C Serum']);
    expect(found.medicineSources).toEqual(['vit. c serum daily']);
    expect(found.leftover).toBe('BP ok');
  });

  it('Arabic commas split parts too', async () => {
    const found = parseSmartNote(
      'حكة، ضغط الدم طبيعي',
      [],
      await loadSmartNoteReading('ar'),
    );
    expect(found.chips.map(({ source }) => source)).toEqual(['حكة']);
    expect(found.leftover).toBe('ضغط الدم طبيعي');
  });
});

describe('foldSmartNoteText', () => {
  it('folds case, accents, full-width forms, Arabic marks and the nukta', () => {
    expect(foldSmartNoteText('Démangeaisons  RÖTUNG ＰＲＰ Straße')).toBe(
      'demangeaisons rotung prp strasse',
    );
    expect(foldSmartNoteText('أَلَم إكزيما حكّة')).toBe('الم اكزيما حكه');
    expect(foldSmartNoteText('झड़ना')).toBe(foldSmartNoteText('झडना'));
  });
});

/** The medicines a note opens under English, from `catalogue`. */
async function medicinesOf(note: string, catalogue: readonly string[]) {
  return parseSmartNote(note, catalogue, await loadSmartNoteReading('en')).medicines;
}

/** The chip texts a note files under `locale`. */
async function textsOf(locale: I18nLocale, note: string) {
  return (await chipsOf(locale, note)).map(([, text]) => text);
}

describe('the adversarial review of the smart note (bugs 93, 100, 103)', () => {
  it('a negation reaches five words at most, and "so", "start" end it', async () => {
    expect(await textsOf('en', 'no itching so start PRP')).toEqual(['PRP']);
    expect(await medicinesOf('no itching so start isotretinoin', WIDER_CATALOG)).toEqual([
      'Isotretinoin 20 mg',
    ]);
    expect(await textsOf('en', 'Nil significant history acne since 2 years')).toEqual([
      'Acne',
    ]);
    expect(await textsOf('en', 'no fever cough cold or chills reported itching')).toEqual(
      ['Itching'],
    );
    expect(await textsOf('en', 'no history of acne')).toEqual([]);
    expect(await textsOf('zh', '无发热咳嗽头痛恶心呕吐腹泻便秘等症状瘙痒')).toEqual([
      '瘙痒',
    ]);
    const found = parseSmartNote(
      'No response to doxy so start isotretinoin and PRP',
      WIDER_CATALOG,
      await loadSmartNoteReading('en'),
    );
    expect(found.chips.map(({ text }) => text)).toEqual(['PRP']);
    expect(found.medicines).toContain('Isotretinoin 20 mg');
  });

  it('a pseudo-negation ("no improvement in") negates nothing', async () => {
    expect(await textsOf('en', 'no improvement in acne')).toEqual(['Acne']);
    expect(await textsOf('en', 'no change in itching')).toEqual(['Itching']);
    expect(await textsOf('en', 'no relief from pain')).toEqual(['Pain']);
    expect(await textsOf('en', 'no increase in redness')).toEqual(['Redness']);
    expect(await textsOf('en', 'not only itching but also redness')).toEqual([
      'Itching',
      'Redness',
    ]);
    expect(await medicinesOf('no known allergies to doxy', WIDER_CATALOG)).toEqual([
      'Doxy 100',
    ]);
  });

  it.each([
    ['hi', 'खुजली में कोई सुधार नहीं', 'खुजली'],
    ['zh', '瘙痒未改善', '瘙痒'],
    ['es', 'sin mejoría del picor', 'Picazón'],
    ['fr', "pas d'amélioration des démangeaisons", 'Démangeaisons'],
    ['de', 'keine Besserung des Juckreizes', 'Juckreiz'],
    ['it', 'nessun miglioramento del prurito', 'Prurito'],
    ['pt', 'sem melhora da coceira', 'Coceira'],
    ['ar', 'لا تحسن في الحكة', 'حكة'],
    ['ja', 'かゆみ改善なし', 'かゆみ'],
    ['ja', 'かゆみが治らない', 'かゆみ'],
    ['ko', '가려움 호전 없음', '가려움'],
  ] as const)('%s: "%s" still files its complaint', async (locale, note, chip) => {
    expect(await textsOf(locale, note)).toEqual([chip]);
  });

  it('ja and ko: a negation after the word needs it right before, a particle at most', async () => {
    expect(await textsOf('ja', 'かゆみや赤みはない')).toEqual([]);
    expect(await textsOf('ja', 'シミが少ない')).toEqual(['シミ']);
    expect(await textsOf('ja', 'かゆみがあり赤みはない')).toEqual(['かゆみ']);
    expect(await textsOf('ja', 'かゆみはないがニキビ')).toEqual(['ニキビ']);
    expect(await textsOf('ko', '가려움과 홍조 없음')).toEqual([]);
    expect(await textsOf('ko', '가려움이 심하고 홍조는 없음')).toEqual(['가려움']);
  });

  it('zh: 不 and 未 deny only the word right after them', async () => {
    expect(await textsOf('zh', '不规则色素沉着')).toEqual(['色素沉着']);
    expect(await textsOf('zh', '未经治疗的痤疮')).toEqual(['痤疮']);
    expect(await textsOf('zh', '不痒')).toEqual([]);
    expect(await textsOf('zh', '未见痤疮')).toEqual([]);
    expect(await textsOf('zh', '无明显瘙痒')).toEqual([]);
  });

  it('a medicine named by an everyday word needs its next word too', async () => {
    const catalogue = [
      'Acne Clear Gel',
      'Sun Protect Cream',
      'Glow Cream',
      'Zifi 200',
      'Vit C Serum',
      ...WIDER_CATALOG,
    ];
    expect(await medicinesOf('skin is clear now', catalogue)).toEqual([]);
    expect(await medicinesOf('sun exposure daily', catalogue)).toEqual([]);
    expect(await medicinesOf('start acne clear gel', catalogue)).toEqual([
      'Acne Clear Gel',
    ]);
    expect(await medicinesOf('sun protect cream daily', catalogue)).toEqual([
      'Sun Protect Cream',
    ]);
    expect(await medicinesOf('Glow cream for tan', catalogue)).toEqual(['Glow Cream']);
    expect(await medicinesOf('flubolt', catalogue)).toEqual(['Flubolt 400']);
    expect(await medicinesOf('start isotretinoin 20 and doxy', catalogue)).toEqual([
      'Isotretinoin 20 mg',
      'Doxy 100',
    ]);
    expect(await medicinesOf('hair growth serum at night', catalogue)).toEqual([
      'Hair Growth Serum',
    ]);
    expect(await medicinesOf('zifi', catalogue)).toEqual(['Zifi 200']);
    expect(await medicinesOf('vit c serum', catalogue)).toEqual(['Vit C Serum']);
  });

  it('a strength in the note picks that strength', async () => {
    const catalogue = [
      'Minoxidil 5% Solution',
      'Minoxidil 10% Solution',
      'Flubolt 400',
      'Flubolt 200',
      'Doxy 100',
      'Doxy 200',
    ];
    expect(await medicinesOf('minoxidil 10%', catalogue)).toEqual([
      'Minoxidil 10% Solution',
    ]);
    expect(await medicinesOf('flubolt', catalogue)).toEqual([
      'Flubolt 400',
      'Flubolt 200',
    ]);
    expect(await medicinesOf('Doxy 100 and Doxy 200', catalogue)).toEqual([
      'Doxy 100',
      'Doxy 200',
    ]);
  });

  it.each([
    'stop doxy',
    'stopped doxy',
    'discontinue doxy',
    'avoid doxy',
    'allergic to doxy',
    'allergy to doxy',
  ])('"%s" opens nothing', async (note) => {
    expect(await medicinesOf(note, WIDER_CATALOG)).toEqual([]);
  });

  it('"pain free", "pain-free", "itch free" file nothing', async () => {
    expect(await textsOf('en', 'pain free')).toEqual([]);
    expect(await textsOf('en', 'pain-free')).toEqual([]);
    expect(await textsOf('en', 'itch free')).toEqual([]);
    expect(await textsOf('en', 'acne free now, itching')).toEqual(['Itching']);
  });

  it('hi "पर" is "on", not "but"; ar "ولا" negates', async () => {
    expect(await textsOf('hi', 'खुजली चेहरे पर नहीं')).toEqual([]);
    expect(await textsOf('hi', 'खुजली चेहरे पर नहीं, दर्द')).toEqual(['दर्द']);
    expect(await textsOf('ar', 'لا حكة ولا احمرار')).toEqual([]);
    expect(await textsOf('ar', 'المريض يعاني من حكة')).toEqual(['حكة']);
  });

  it('a negated part stays in what the box keeps', async () => {
    const found = parseSmartNote(
      'pain free, stop doxy, BP ok',
      WIDER_CATALOG,
      await loadSmartNoteReading('en'),
    );
    expect(found.chips).toEqual([]);
    expect(found.medicines).toEqual([]);
    expect(found.leftover).toBe('pain free, stop doxy, BP ok');
  });
});

/** A catalogue with strengths, a dose-less brand and names of everyday words. */
const STRENGTH_CATALOG = [
  'Doxy 100',
  'Doxy 200',
  'Isotretinoin 20 mg',
  'Tretinoin 0.025% Cream',
  'Minoxidil 5% Solution',
  'Minoxidil 10% Solution',
  'Start Cream',
  'Plan B',
];

describe('the second adversarial review of the smart note (bugs 93, 100, 103)', () => {
  it('after-"free" denies only the word right before it, never "free of …"', async () => {
    expect(await textsOf('en', 'hair fall free of dandruff')).toEqual(['Hair fall']);
    expect(await textsOf('en', 'acne free of cost peel')).toEqual(['Acne', 'Peel']);
    expect(await textsOf('en', 'itching pain free')).toEqual(['Itching']);
    expect(await textsOf('en', 'scalp free of dandruff')).toEqual([]);
    const found = parseSmartNote(
      'acne free sample of doxy',
      STRENGTH_CATALOG,
      await loadSmartNoteReading('en'),
    );
    expect(found.chips.map(({ text }) => text)).toEqual(['Acne']);
    expect(found.medicines).toEqual(['Doxy 100', 'Doxy 200']);
  });

  it('"no further" denies', async () => {
    expect(await textsOf('en', 'no further hair fall')).toEqual([]);
    expect(await textsOf('en', 'no further itching')).toEqual([]);
  });

  it('a medicine that did not work opens nothing; its complaint is still filed', async () => {
    for (const note of [
      'no response to isotretinoin',
      'not responding to isotretinoin',
      'no improvement with isotretinoin',
      'no improvement on isotretinoin',
      'failed isotretinoin',
    ]) {
      expect(await medicinesOf(note, STRENGTH_CATALOG)).toEqual([]);
    }
    expect(await medicinesOf('no improvement with doxy', STRENGTH_CATALOG)).toEqual([]);
    expect(await textsOf('en', 'no improvement with doxy, acne')).toEqual(['Acne']);
    expect(await textsOf('en', 'no improvement in acne')).toEqual(['Acne']);
  });

  it.each([
    'itching: no',
    'itching - no',
    'acne? no',
    'acne: none',
    'itching: nil',
    'itching -ve',
    'itching negative',
    'ruled out melasma',
    'melasma ruled out',
    'r/o melasma',
    'rule out melasma',
  ])('"%s" files nothing', async (note) => {
    expect(await textsOf('en', note)).toEqual([]);
  });

  it.each([
    ['de', 'Juckreiz: nein', 'keine Besserung unter doxy'],
    ['fr', 'démangeaisons : non', "pas d'amélioration sous doxy"],
    ['es', 'picor: ninguno', 'sin respuesta a doxy'],
    ['it', 'prurito: nessuno', 'nessun miglioramento con doxy'],
    ['pt', 'coceira: não', 'sem melhora com doxy'],
  ] as const)(
    '%s: a templated answer denies, a failed drug opens nothing',
    async (locale, answer, failed) => {
      expect(await textsOf(locale, answer)).toEqual([]);
      const reading = await loadSmartNoteReading(locale);
      expect(parseSmartNote(failed, STRENGTH_CATALOG, reading).medicines).toEqual([]);
    },
  );

  it('a templated line still files what it answers yes to', async () => {
    expect(await textsOf('en', 'itching: no, redness: yes')).toEqual(['Redness']);
    expect(await textsOf('en', 'acne - no better')).toEqual(['Acne']);
  });

  it('it: "niente" negates', async () => {
    expect(await textsOf('it', 'niente prurito, rossore')).toEqual(['Arrossamento']);
  });

  it('a decimal point does not split the note', async () => {
    const reading = await loadSmartNoteReading('en');
    const dose = parseSmartNote('isotretinoin 0.5 mg/kg', STRENGTH_CATALOG, reading);
    expect(dose.medicines).toEqual(['Isotretinoin 20 mg']);
    expect(dose.leftover).toBe('');
    const cream = parseSmartNote('tretinoin 0.025%', STRENGTH_CATALOG, reading);
    expect(cream.medicines).toEqual(['Tretinoin 0.025% Cream']);
    expect(cream.leftover).toBe('');
    expect(parseSmartNote('acne 2.5 months', [], reading).chips).toEqual([
      { field: 'complaints', text: 'Acne', source: 'acne 2.5 months' },
    ]);
  });

  it('a strength glued to its unit, its name or spaced from "%" still picks it', async () => {
    expect(await medicinesOf('doxy 200mg', STRENGTH_CATALOG)).toEqual(['Doxy 200']);
    expect(await medicinesOf('doxy-100', STRENGTH_CATALOG)).toEqual(['Doxy 100']);
    expect(await medicinesOf('minoxidil 5 %', STRENGTH_CATALOG)).toEqual([
      'Minoxidil 5% Solution',
    ]);
  });

  it('a name that starts with a stop or medicine word needs the whole name', async () => {
    expect(await medicinesOf('start isotretinoin', STRENGTH_CATALOG)).toEqual([
      'Isotretinoin 20 mg',
    ]);
    expect(await medicinesOf('plan: start doxy', STRENGTH_CATALOG)).toEqual([
      'Doxy 100',
      'Doxy 200',
    ]);
    expect(await medicinesOf('start doxy and cream', STRENGTH_CATALOG)).toEqual([
      'Doxy 100',
      'Doxy 200',
    ]);
    expect(await medicinesOf('start cream at night', STRENGTH_CATALOG)).toEqual([
      'Start Cream',
    ]);
    expect(await medicinesOf('plan b', STRENGTH_CATALOG)).toEqual(['Plan B']);
  });

  it('everyday phrases with "no" deny nothing', async () => {
    expect(await textsOf('en', 'no sleep because of itching')).toEqual(['Itching']);
    expect(await textsOf('en', 'can not sleep due to itching')).toEqual(['Itching']);
    expect(await textsOf('en', 'none of the creams helped acne')).toEqual(['Acne']);
    expect(await textsOf('en', 'not responding to treatment acne persists')).toEqual([
      'Acne',
    ]);
    expect(await medicinesOf('no side effects with doxy', STRENGTH_CATALOG)).toEqual([
      'Doxy 100',
      'Doxy 200',
    ]);
  });

  it('reads an 8,000-character note in linear time', async () => {
    const english = await loadSmartNoteReading('en');
    const japanese = await loadSmartNoteReading('ja');
    const catalogue = Array.from(
      { length: 3000 },
      (_, index) =>
        `Brand${String(index).replace(/\d/g, (digit) => 'abcdefghij'[Number(digit)] ?? '')} ${index % 500} mg Tablet`,
    );
    const long = (unit: string) =>
      unit.repeat(Math.ceil(8000 / unit.length)).slice(0, 8000);
    const notes = [
      [long('no itching no redness no pain no acne '), english],
      [
        long('no itching and redness with pain, acne hair fall PRP suggest doxy '),
        english,
      ],
      [long('itching redness pain acne tan no '), english],
      [long('かゆみはない、赤み、PRPを勧める。'), japanese],
    ] as const;
    for (const [note, reading] of notes) {
      const started = performance.now();
      parseSmartNote(note, catalogue, reading);
      expect(performance.now() - started).toBeLessThan(1000);
    }
  }, 60_000);
});

describe('a templated answer that ends its line (bug 93, final review)', () => {
  it.each([
    ['Itching: no\nRedness: yes', ['Redness']],
    ['Itching: no\r\nRedness: yes', ['Redness']],
    ['Itching: no  \nRedness: no\nAcne: yes', ['Acne']],
    ['itching: none\nacne', ['Acne']],
  ])('%j files only what it answers yes to', async (note, chips) => {
    expect(await textsOf('en', note)).toEqual(chips);
  });
});
