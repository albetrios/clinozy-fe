import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';

import i18n from '@/lib/i18n/i18n.ts';
import { I18N_NAMESPACES } from '@/lib/i18n/namespaces.ts';
import type { Role } from '@/shared/api/app/app-schema.ts';
import { viewablePatientFileSections } from '@/shared/app/patient-file-sections.ts';
import { PRESET_CODES } from '@/tests/utils/app-preset-codes.ts';

import {
  feedbackCountsText,
  feedbackSectionOf,
  followedLabel,
  ratingTone,
  scoreTone,
} from './patient-feedback.ts';

const t = i18n.getFixedT('en', I18N_NAMESPACES.patientFile) as TFunction;

describe('the file’s feedback words and tones', () => {
  it('counts check-ins and reviews in words', () => {
    expect(feedbackCountsText(t, { checkIns: 2, reviews: 1 })).toBe(
      '2 check-ins · 1 review',
    );
  });

  it('names how far the advice was followed', () => {
    expect(followedLabel(t, 'not_at_all')).toBe('Not at all');
    expect(followedLabel(t, 'mostly')).toBe('Mostly');
  });

  it('tones a score 1–4 blush, 5–7 butter, 8–10 sage (H:4396)', () => {
    expect([1, 4, 5, 7, 8, 10].map(scoreTone)).toEqual([
      'blush',
      'blush',
      'butter',
      'butter',
      'sage',
      'sage',
    ]);
  });

  it('tones a rating 4–5 butter, 3 stone, 1–2 blush (H:4398)', () => {
    expect([5, 4, 3, 2, 1].map(ratingTone)).toEqual([
      'butter',
      'butter',
      'stone',
      'blush',
      'blush',
    ]);
  });
});

/** Where a preset role's Feedback card is — its sections and review codes as the file reads them. */
function feedbackSectionFor(role: Role) {
  const codes: readonly string[] = PRESET_CODES[role];
  const canCode = (code: string) => codes.includes(code);
  const viewable = viewablePatientFileSections({
    patients: canCode('patient:read'),
    billing: canCode('payment:read'),
    canCode,
  });
  return feedbackSectionOf(viewable, {
    log: canCode('patient_review:create'),
    edit: canCode('patient_review:update'),
    remove: canCode('patient_review:delete'),
  });
}

describe('feedbackSectionOf (bug 165, VC9)', () => {
  it.each([
    ['marketing', 'timeline'],
    ['front_desk', 'timeline'],
    ['therapist', 'overview'],
    ['doctor', 'overview'],
    ['admin', 'overview'],
    ['accountant', null],
    ['pharmacist', null],
  ] as const)('puts the %s’s Feedback card on %s', (role, section) => {
    expect(feedbackSectionFor(role)).toBe(section);
  });

  it('follows the codes: a review code alone opens it on the Overview, none shuts it', () => {
    const none = { log: false, edit: false, remove: false };
    expect(feedbackSectionOf(['timeline'], none)).toBeNull();
    expect(feedbackSectionOf(['timeline'], { ...none, edit: true })).toBe('timeline');
    expect(feedbackSectionOf(['timeline', 'overview'], none)).toBe('overview');
  });
});
