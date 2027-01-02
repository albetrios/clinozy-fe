import type { FeedbackItem } from '@/shared/api/app/feedback-contracts.ts';

/**
 * What the member may do with a patient's feedback. Check-ins are part of the file
 * (`patient:update`); reviews have their own codes (clinozy-be D83 (4)) — so Marketing logs the
 * reviews patients give without changing the file, and the roles that change the file keep
 * logging them.
 */
export interface FeedbackAccess {
  /**
   * Read check-ins — how the patient feels is a medical detail (PF26, `readsMedicalDetails`):
   * without it (Marketing, bug 165) the card holds reviews only — no check-in, no check-in count,
   * no feel, score or trend.
   */
  readsCheckIns: boolean;
  /** Log and edit a check-in, and log its follow-ups (`patient:update`). */
  checkIns: boolean;
  /**
   * Remove a check-in and Undo it — `patient:update` and `patient:delete`, as the server asks on
   * `DELETE …/check-ins/:id` and its restore (VC8).
   */
  removeCheckIn: boolean;
  /** Log a review (`patient_review:create`). */
  logReview: boolean;
  /** Edit a review and log what was done about it (`patient_review:update`). */
  editReview: boolean;
  /** Remove a review (`patient_review:delete`). */
  removeReview: boolean;
}

/** Feedback for a member who may only read it. */
export const READ_ONLY_FEEDBACK: FeedbackAccess = {
  readsCheckIns: true,
  checkIns: false,
  removeCheckIn: false,
  logReview: false,
  editReview: false,
  removeReview: false,
};

/** Whether "Log feedback" has anything to offer — a check-in or a review. */
export function canLogFeedback(access: FeedbackAccess): boolean {
  return access.checkIns || access.logReview;
}

/** What one card offers: Edit and its follow-ups, and Remove — each by its kind's codes. */
export function feedbackItemAccess(
  item: Pick<FeedbackItem, 'kind'>,
  access: FeedbackAccess,
): { canEdit: boolean; canRemove: boolean } {
  return item.kind === 'checkIn'
    ? { canEdit: access.checkIns, canRemove: access.removeCheckIn }
    : { canEdit: access.editReview, canRemove: access.removeReview };
}

/** The cards a member may see: a member who may not read check-ins sees the reviews only (PF26). */
export function visibleFeedback(
  items: readonly FeedbackItem[],
  access: Pick<FeedbackAccess, 'readsCheckIns'>,
): readonly FeedbackItem[] {
  return access.readsCheckIns ? items : items.filter((item) => item.kind === 'review');
}
