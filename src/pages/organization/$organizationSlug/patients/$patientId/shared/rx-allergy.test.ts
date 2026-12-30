import { describe, expect, it } from 'vitest';

import type { RxCatalogMedicine } from '@/shared/api/app/prescriptions-contracts.ts';

import {
  emptyRxLine,
  type RxFormLine,
} from '../prescriptions/components/PrescriptionDrawer/rx-form.ts';
import { allergyStems, rxAllergyMatches } from './rx-allergy.ts';

function medicine(name: string, composition: string | null): RxCatalogMedicine {
  return {
    name,
    medicineId: `med_${name}`,
    composition,
    stock: 5,
    form: 'oral',
    last: null,
  };
}

const CATALOG = [
  medicine('Septran DS', 'Sulfamethoxazole 800 mg + Trimethoprim 160 mg'),
  medicine('Amoxyclav 625', 'Amoxicillin 500 mg + Clavulanic acid 125 mg'),
  medicine('Doxycycline 100', 'Doxycycline hyclate 100 mg'),
  medicine('Aceclofenac 100', 'Aceclofenac 100 mg'),
  medicine('Cetirizine 10', 'Cetirizine 10 mg'),
  medicine('Zifi 200', 'Cefixime 200 mg'),
];

const line = (medicineName: string, fields: Partial<RxFormLine> = {}): RxFormLine => ({
  ...emptyRxLine(),
  medicineName,
  medicineId: CATALOG.find((row) => row.name === medicineName)?.medicineId ?? null,
  ...fields,
});

/** Whether an allergy warns on a medicine, by its name and what the store says is in it. */
const warns = (allergy: string, medicineName: string, composition?: string) =>
  rxAllergyMatches(
    [line(medicineName)],
    composition ? [medicine(medicineName, composition)] : [],
    [allergy],
  ).length > 0;

describe('allergyStems — the words an allergy is read by', () => {
  it('drops the words every allergy is written with', () => {
    expect(allergyStems('Sulfa drugs')).toContain('sulfa');
    expect(allergyStems('Sulfa drugs')).not.toContain('drugs');
    expect(allergyStems('Allergic to nickel')).toEqual(['nickel']);
  });

  it('reads a family named by its class or by one member', () => {
    expect(allergyStems('Penicillin')).toEqual(
      expect.arrayContaining(['amoxicillin', 'amoxyclav', 'cloxacillin']),
    );
    expect(allergyStems('Amoxicillin')).toEqual(expect.arrayContaining(['ampicillin']));
    expect(allergyStems('NSAIDs')).toEqual(
      expect.arrayContaining(['ibuprofen', 'aceclofenac']),
    );
    expect(allergyStems('Cephalosporins')).toEqual(
      expect.arrayContaining(['cef', 'ceph']),
    );
  });

  it('reads every family by any of its members, the short stems too (bug 21)', () => {
    for (const member of ['Cefixime', 'cephalexin', 'Allergic to Cefuroxime']) {
      expect(allergyStems(member)).toEqual(expect.arrayContaining(['cef', 'ceph']));
    }
    expect(allergyStems('Amoxicillin')).toContain('ampicillin');
    expect(allergyStems('Doxycycline')).toContain('minocycline');
    expect(allergyStems('Ibuprofen')).toContain('diclofenac');
    expect(allergyStems('Cetirizine')).toEqual(['cetirizine']);
  });

  it('reads nothing from words too short or generic', () => {
    expect(allergyStems('Drug')).toEqual([]);
    expect(allergyStems('egg')).toEqual([]);
  });
});

describe('rxAllergyMatches — the lines that match the patient’s allergies', () => {
  it('names a line by the store’s composition (Sulfa drugs → Septran DS)', () => {
    const lines = [line('Cetirizine 10'), line('Septran DS')];
    expect(rxAllergyMatches(lines, CATALOG, ['Sulfa drugs'])).toEqual([
      { index: 1, medicineName: 'Septran DS', allergies: ['Sulfa drugs'] },
    ]);
  });

  it('names a line by a family member in its composition', () => {
    const lines = [line('Amoxyclav 625'), line('Doxycycline 100'), line('Zifi 200')];
    const matches = rxAllergyMatches(lines, CATALOG, [
      'Penicillin',
      'Tetracyclines',
      'Cephalosporin',
    ]);
    expect(matches.map((match) => [match.medicineName, match.allergies])).toEqual([
      ['Amoxyclav 625', ['Penicillin']],
      ['Doxycycline 100', ['Tetracyclines']],
      ['Zifi 200', ['Cephalosporin']],
    ]);
  });

  it('warns on a sister medicine of the one the patient is allergic to (bug 21)', () => {
    const named = (allergy: string, medicineName: string) =>
      rxAllergyMatches([line(medicineName)], CATALOG, [allergy]).map(
        (match) => match.allergies,
      );
    expect(named('Cefixime', 'Cephalexin')).toEqual([['Cefixime']]);
    expect(named('Cephalexin', 'Zifi 200')).toEqual([['Cephalexin']]);
    expect(named('Cefixime', 'Cetirizine 10')).toEqual([]);
  });

  it('reads a typed name the store lacks by its name alone, in any case', () => {
    const lines = [line('IBUPROFEN 400 tablet')];
    expect(rxAllergyMatches(lines, CATALOG, ['NSAID'])).toEqual([
      { index: 0, medicineName: 'IBUPROFEN 400 tablet', allergies: ['NSAID'] },
    ]);
  });

  it('lists every allergy one line matches', () => {
    const lines = [line('Aceclofenac 100')];
    expect(
      rxAllergyMatches(lines, CATALOG, ['NSAIDs', 'Aceclofenac'])[0]?.allergies,
    ).toEqual(['NSAIDs', 'Aceclofenac']);
  });

  it('matches nothing without allergies, for blank lines or unrelated ones', () => {
    const lines = [line(''), line('Cetirizine 10')];
    expect(rxAllergyMatches(lines, CATALOG, null)).toEqual([]);
    expect(rxAllergyMatches(lines, CATALOG, [])).toEqual([]);
    expect(rxAllergyMatches(lines, CATALOG, ['Nickel', 'Latex'])).toEqual([]);
  });
});

describe('the usual spellings of the generic names (bug 66)', () => {
  it.each([
    // Penicillins — the combination, whole, dashed or spaced, and the older spellings.
    ['Penicillin', 'Amoxiclav 625'],
    ['Penicillin', 'amoxyclav'],
    ['Penicillin', 'Co-amoxiclav'],
    ['Penicillin', 'co-amoxyclav 625'],
    ['Penicillin', 'Co\u2011amoxiclav'],
    ['Penicillin', 'Co amoxiclav'],
    ['Penicillin', 'Amoxi-clav'],
    ['Penicillin', 'Amoxycillin 500'],
    ['Penicillin', 'Amoxicillin 500'],
    ['Penicillin', 'Benzylpenicillin'],
    ['Penicillin', 'Phenoxymethylpenicillin'],
    ['Penicillin', 'Oxacillin'],
    ['Penicillin', 'Meticillin'],
    ['Penicillin', 'Co-fluampicil'],
    ['Beta-lactam', 'Amoxiclav'],
    ['Betalactam', 'Amoxiclav'],
    // The allergy written with the combination's own name.
    ['Co-amoxiclav', 'Amoxicillin 500'],
    ['Co-amoxiclav', 'Co-amoxiclav'],
    ['Co-amoxiclav', 'Amoxiclav 625'],
    ['Amoxiclav', 'Co-amoxiclav'],
    ['Amoxiclav', 'Ampicillin'],
    ['Amoxiclav', 'Penicillin V'],
    // Sulfonamides.
    ['Sulfa drugs', 'Cotrimoxazole DS'],
    ['Sulfa drugs', 'Co-trimoxazole'],
    ['Sulpha', 'co trimoxazole'],
    ['Sulfa drugs', 'Sulphamethoxazole'],
    ['Sulfa drugs', 'Trimethoprim-sulfamethoxazole'],
    ['Sulfa drugs', 'Sulfisoxazole'],
    ['Sulfa drugs', 'Sulphisoxazole'],
    ['Sulfa drugs', 'Sulfathiazole'],
    ['Co-trimoxazole', 'Silver sulphadiazine cream'],
    ['Cotrimoxazole', 'Sulfasalazine'],
    // Cephalosporins.
    ['Cephalosporin', 'Cefalexin'],
    ['Cefalosporins', 'Cephalexin'],
    ['Cephalexin', 'Kefalexin'],
    ['Kefalexin', 'Cefixime 200'],
    // Tetracyclines.
    ['Tetracycline', 'Lymecycline'],
    ['Tetracycline', 'Limecycline'],
    ['Doxycycline', 'Sarecycline'],
    ['Tetracycline', 'Demeclocycline'],
    // Anti-inflammatory drugs.
    ['NSAIDs', 'Indometacin'],
    ['NSAIDs', 'Indomethacin'],
    ['Non-steroidal anti-inflammatory drugs', 'Ibuprofen 400'],
    ['Aspirin', 'Acetylsalicylic acid'],
    ['Acetylsalicylic acid', 'Diclofenac'],
    ['Ibuprofen', 'Ketoprofen gel'],
    ['Diclofenac', 'Meloxicam'],
    ['NSAIDs', 'Paracetamol-ibuprofen'],
  ])('an allergy to %s warns on %s', (allergy, medicineName) => {
    expect(warns(allergy, medicineName)).toBe(true);
  });

  it.each([
    ['Penicillin', 'Doxy 100'],
    ['Tetracycline', 'Doxy 100'],
    ['Sulfa drugs', 'Doxy 100'],
    ['Penicillin', 'Penicillamine'],
    ['Penicillin', 'Cefixime 200'],
    ['Penicillin', 'Azithromycin'],
    ['Co-amoxiclav', 'Co-codamol'],
    ['Co-amoxiclav', 'Co-trimoxazole'],
    ['Amoxiclav', 'Aciclovir'],
    ['Sulfa drugs', 'Hydrochlorothiazide'],
    ['Sulfa drugs', 'Clotrimazole cream'],
    ['Sulfa drugs', 'Trimethoprim 100'],
    ['Sulfa drugs', 'Sulfur soap'],
    ['Co-trimoxazole', 'Co-amoxiclav'],
    ['Co-trimoxazole', 'Clotrimazole'],
    ['Cephalosporin', 'Cetirizine 10'],
    ['Cephalosporin', 'Kefir'],
    ['Cephalosporin', 'X-Cef soap'],
    ['Tetracycline', 'Cycloserine'],
    ['Tetracycline', 'Azithromycin'],
    ['NSAIDs', 'Salicylic acid 2%'],
    ['NSAIDs', 'Paracetamol 650'],
    ['Non-steroidal anti-inflammatory drugs', 'Anti-dandruff shampoo'],
    ['Non-steroidal anti-inflammatory drugs', 'Antihistamine'],
    ['Non-steroidal anti-inflammatory drugs', 'Steroidal cream'],
  ])('an allergy to %s does not warn on %s', (allergy, medicineName) => {
    expect(warns(allergy, medicineName)).toBe(false);
  });

  it('reads a sulfate salt as no sulfonamide, but an allergy to sulfates as one to them', () => {
    expect(warns('Sulfa drugs', 'Neomycin ointment', 'Neomycin sulfate 0.5%')).toBe(
      false,
    );
    expect(warns('Sulpha', 'Zinc sulphate')).toBe(false);
    expect(warns('Sulfates', 'Septran DS', 'Sulfamethoxazole 800 mg')).toBe(false);
    expect(warns('Sulfate', 'Sodium lauryl sulfate')).toBe(true);
    expect(warns('Sulphates', 'Zinc sulfate')).toBe(true);
    expect(warns('Sulfate–rash', 'Zinc sulphate')).toBe(true);
  });

  it('reads the parts of a dashed name in the store’s composition too', () => {
    expect(warns('Penicillin', 'Clavam 625', 'Co-amoxiclav 625 mg')).toBe(true);
    expect(warns('Penicillin', 'Tazact 4.5', 'Tazobactam-piperacillin')).toBe(true);
  });

  it.each([
    ['Paracetamol–rash', 'Paracetamol 650'],
    ['Paracetamol—rash', 'Paracetamol 650'],
    ['Paracetamol-rash', 'Paracetamol 650'],
    ['Paracetamol‑rash', 'Paracetamol 650'],
    ['Paracetamol - rash', 'Paracetamol 650'],
    ['Rash-paracetamol', 'Paracetamol 650'],
    ['Azithromycin—hives', 'Azithromycin 500'],
    ['Azithromycin-hives', 'Azithral 500 azithromycin'],
    ['Azithromycin—hives', 'Azithral 500 azithromycin'],
    ['Tranexamic—nausea', 'Tranexamic acid'],
    ['Tranexamic-nausea', 'Tranexamic acid'],
    ['Lidocaine–adrenaline', 'Lidocaine gel'],
    ['Lidocaine-adrenaline', 'Adrenaline 1:1000'],
    ['Penicillin-rash', 'Amoxiclav 625'],
    ['Co‑amoxiclav—hives', 'Ampicillin'],
    ['Sulfa-swelling', 'Cotrimoxazole DS'],
  ])(
    'an allergy written "%s" warns on %s, whatever its dash',
    (allergy, medicineName) => {
      expect(warns(allergy, medicineName)).toBe(true);
    },
  );

  it.each([
    ['Paracetamol-rash', 'Rash cream'],
    ['Paracetamol–rash', 'Rash cream'],
    ['Paracetamol-rash', 'Anti-rash cream'],
    ['Azithromycin-hives', 'Hives relief lotion'],
    ['Aspirin-swelling', 'Swelling gel'],
    ['Tranexamic-nausea', 'Nausea tablet'],
    ['Ibuprofen-itching', 'Itching lotion'],
    ['Latex-reaction', 'Reaction cream'],
    ['Anti-inflammatory', 'Antihistamine'],
    ['Anti-inflammatory', 'Anti-dandruff shampoo'],
    ['Anti-dandruff', 'Antacid gel'],
    ['Anti-dandruff', 'Anti-itch lotion'],
    ['Beta-lactam', 'Betamethasone cream'],
    ['Beta-lactam', 'Betahistine'],
    ['Beta-lactam', 'Lactulose'],
    ['Skin-test positive', 'Testosterone gel'],
    ['Paracetamol-rash', 'Azithromycin 500'],
    ['Sulphates–rash', 'Co-trimoxazole'],
    ['Sulfate-free', 'Cotrimoxazole DS'],
    ['Sulfa-test', 'Zinc sulfate'],
  ])('an allergy written "%s" does not warn on %s', (allergy, medicineName) => {
    expect(warns(allergy, medicineName)).toBe(false);
  });
});

describe('allergies as people write them (bug 66, review)', () => {
  it.each([
    // Classes, spaced as well as dashed.
    ['Beta lactam', 'Amoxicillin 500'],
    ['beta lactams', 'Amoxiclav 625'],
    ['Beta lactam antibiotics', 'Ampicillin'],
    ['Anti-inflammatory drugs', 'Ibuprofen 400'],
    ['Anti inflammatory', 'Diclofenac gel'],
    ['Antiinflammatories', 'Aceclofenac 100'],
    ['Non steroidal anti inflammatory', 'Ibuprofen 400'],
    ['Non steroidal', 'Naproxen'],
    // Penicillins.
    ['Penicilin', 'Amoxicillin 500'],
    ['Pen-V', 'Amoxicillin 500'],
    ['Pen V', 'Penicillin V 250'],
    ['Pen G', 'Ampicillin'],
    // PF25: sulphur means the sulfa drugs here, and sulphur itself.
    ['Sulphur', 'Cotrimoxazole DS'],
    ['Sulfur', 'Sulphamethoxazole'],
    ['Sulphur drugs', 'Silver sulfadiazine cream'],
    ['Sulphur', 'Sulfur soap'],
    ['Sulfur', 'Sulphur ointment'],
    // The word that names it still counts among ordinary ones.
    ['Salicylic acid', 'Salicylic acid 6%'],
    ['Skin-lightening cream', 'Skin lightening serum'],
    ['Skin rash with amoxicillin', 'Ampicillin'],
    ['Local anaesthetic', 'Anaesthetic gel'],
  ])('an allergy written "%s" warns on %s', (allergy, medicineName) => {
    expect(warns(allergy, medicineName)).toBe(true);
  });

  it.each([
    ['Beta lactam', 'Betamethasone cream'],
    ['Beta lactam', 'Betadine ointment'],
    ['Beta lactam', 'Beta-carotene'],
    ['Beta lactam', 'Lactulose'],
    ['Anti-inflammatory drugs', 'Antifungal cream'],
    ['Anti inflammatory', 'Antiseptic lotion'],
    ['Non steroidal anti inflammatory', 'Anti-dandruff shampoo'],
    ['Steroidal anti-inflammatory', 'Ibuprofen 400'],
    ['Penicilin', 'Penicillamine'],
    ['Pen-V', 'Pentoxifylline'],
    ['Sulphur', 'Zinc sulphate'],
    ['Sulfur', 'Neomycin sulfate'],
    ['Sulphur dioxide', 'Cotrimoxazole DS'],
    ['Sulfa drugs', 'Sulphur soap'],
    ['Salicylic acid', 'Hyaluronic acid serum'],
    ['Skin-lightening cream', 'Moisturising cream'],
    ['Skin rash with amoxicillin', 'Skin toner'],
    ['Skin rash with amoxicillin', 'Doxycycline with zinc'],
    ['Local anaesthetic', 'Local cooling spray'],
  ])('an allergy written "%s" does not warn on %s', (allergy, medicineName) => {
    expect(warns(allergy, medicineName)).toBe(false);
  });

  it('reads no acid into another, in the store’s composition either', () => {
    expect(
      warns('Salicylic acid', 'Augmentin', 'Amoxicillin 500 mg + Clavulanic acid 125 mg'),
    ).toBe(false);
  });

  it('matches nothing by words that name neither a product nor what is in it', () => {
    for (const allergy of ['Acid', 'Skin', 'Skin rash', 'Local', 'With', 'Hydroxy']) {
      expect(allergyStems(allergy), allergy).toEqual([]);
    }
  });

  it.each([
    // The fruit acids, by each name they go by.
    ['Alpha hydroxy acid', 'Glycolic acid 6%'],
    ['Alpha-hydroxy acids', 'Lactic acid lotion'],
    ['α-hydroxy acid', 'Mandelic peel'],
    ['AHA', 'Glycolic acid 12%'],
    ['AHAs', 'Malic acid'],
    ['Fruit acids', 'Lactic acid lotion'],
    ['Lactic acid bacillus', 'Lactobacillus sachet'],
    // "Hydroxy" belongs to the word after it.
    ['Hydroxy chloroquine', 'Hydroxychloroquine 200'],
    ['Hydroxy urea', 'Hydroxyurea 500'],
    ['Hydroxy-urea', 'Hydroxy urea 500'],
    ['Hydroxychloroquine', 'Hydroxy chloroquine 200'],
    // Short words that name an allergen.
    ['Tar', 'Coal tar shampoo'],
    ['Coal tar', 'Tar ointment'],
    ['Tar', 'Coal-tar lotion'],
    ['Hair dye', 'Black dye kit'],
    ['Dyes', 'Hair dye'],
    // A product or a place on the body, when the allergy says nothing else.
    ['Shampoo', 'Ketoconazole shampoo'],
    ['Soap', 'Sulfur soap'],
    ['Allergic to soap', 'Neem soap'],
    ['Severe reaction to powder', 'Dusting powder'],
    ['With soap', 'Neem soap'],
    ['Skin lotion', 'Calamine lotion'],
    ['Face wash', 'Neem face wash'],
    ['Hair', 'Hair serum'],
    ['Acne', 'Anti acne gel'],
    ['Face cream', 'Vitamin face cream'],
    ['Hair oil', 'Coconut hair oil'],
    ['Soaps', 'Neem soap'],
    ['Injections', 'Vitamin C injection'],
    ['Face washes', 'Neem face wash'],
    ['Chemical peel', 'Glycolic acid peel'],
    // A final "s", and the Greek letter.
    ['Sulphurs', 'Cotrimoxazole DS'],
    ['Sulfurs', 'Sulphur soap'],
    ['β-lactam', 'Amoxicillin 500'],
    ['β lactams', 'Ampicillin'],
  ])('an allergy written "%s" warns on %s too', (allergy, medicineName) => {
    expect(warns(allergy, medicineName)).toBe(true);
  });

  it.each([
    ['Alpha hydroxy acid', 'Hydroxyzine 25'],
    ['Alpha hydroxy acid', 'Hydroxychloroquine 200'],
    ['Alpha hydroxy acid', 'Hyaluronic acid serum'],
    ['Alpha hydroxy acid', 'Alpha lipoic capsule'],
    ['AHA', 'Citric acid syrup'],
    ['Fruit acids', 'Tartaric acid'],
    ['AHA', 'Lactic acid bacillus sachet'],
    ['Alpha hydroxy acid', 'Lactobacillus capsule'],
    ['Hydroxy urea', 'Urea cream'],
    ['Hydroxy-urea', 'Urea cream'],
    ['Face cream', 'Clotrimazole cream'],
    ['Face cream', 'Neem face wash'],
    ['Hair oil', 'Hair serum'],
    ['Gel', 'Gelatin capsule'],
    ['Chemical peel', 'Chemical sunscreen'],
    ['Tar', 'Tartaric acid'],
    ['Tar', 'Metoprolol tartrate'],
    ['Coal tar', 'Tartrazine tablet'],
    ['Hair dye', 'Hair serum'],
    ['Hair dye', 'Dyed cotton pad'],
    ['Hair dye', 'Dye-free lotion'],
    ['Hair dye', 'Dye free lotion'],
    ['Hair dye', 'Dydrogesterone'],
    ['Urea cream', 'Clotrimazole cream'],
    ['Minoxidil hair lotion', 'Hair lotion'],
    ['Salicylic acid face wash', 'Neem face wash'],
    ['Glycolic peel', 'Lactic peel'],
    ['Acne cream with adapalene', 'Acne cream'],
    ['β-lactam', 'Betamethasone cream'],
  ])('an allergy written "%s" does not warn on %s either', (allergy, medicineName) => {
    expect(warns(allergy, medicineName)).toBe(false);
  });
});
