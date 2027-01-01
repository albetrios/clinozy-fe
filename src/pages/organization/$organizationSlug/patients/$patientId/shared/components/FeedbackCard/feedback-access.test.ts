import { describe, expect, it } from 'vitest';

import {
  canLogFeedback,
  type FeedbackAccess,
  feedbackItemAccess,
  READ_ONLY_FEEDBACK,
  visibleFeedback,
} from './feedback-access.ts';

/** Marketing's feedback (clinozy-be D83 (4)): the reviews, never the file's check-ins. */
const MARKETING: FeedbackAccess = {
  readsCheckIns: false,
  checkIns: false,
  removeCheckIn: false,
  logReview: true,
  editReview: true,
  removeReview: true,
};

describe('feedback access', () => {
  it('offers Log feedback for a check-in or a review — nothing to a reader', () => {
    expect(canLogFeedback(MARKETING)).toBe(true);
    expect(canLogFeedback({ ...READ_ONLY_FEEDBACK, checkIns: true })).toBe(true);
    expect(canLogFeedback(READ_ONLY_FEEDBACK)).toBe(false);
  });

  it('opens a card by its own kind’s codes', () => {
    expect(feedbackItemAccess({ kind: 'review' }, MARKETING)).toEqual({
      canEdit: true,
      canRemove: true,
    });
    expect(feedbackItemAccess({ kind: 'checkIn' }, MARKETING)).toEqual({
      canEdit: false,
      canRemove: false,
    });
    expect(
      feedbackItemAccess({ kind: 'review' }, { ...MARKETING, removeReview: false }),
    ).toEqual({ canEdit: true, canRemove: false });
  });

  it('removes a check-in only with its own remove flag (patient:delete; VC8) — edit is not enough', () => {
    const doctor: FeedbackAccess = { ...MARKETING, readsCheckIns: true, checkIns: true };
    expect(feedbackItemAccess({ kind: 'checkIn' }, doctor)).toEqual({
      canEdit: true,
      canRemove: false,
    });
    expect(
      feedbackItemAccess({ kind: 'checkIn' }, { ...doctor, removeCheckIn: true }),
    ).toEqual({ canEdit: true, canRemove: true });
  });

  it('keeps the reviews alone for a member who may not read check-ins (PF26, bug 165)', () => {
    const items = [
      { kind: 'checkIn', id: 'chk' },
      { kind: 'review', id: 'rev' },
    ] as unknown as Parameters<typeof visibleFeedback>[0];
    expect(visibleFeedback(items, MARKETING).map((item) => item.id)).toEqual(['rev']);
    expect(visibleFeedback(items, { readsCheckIns: true })).toHaveLength(2);
  });
});
