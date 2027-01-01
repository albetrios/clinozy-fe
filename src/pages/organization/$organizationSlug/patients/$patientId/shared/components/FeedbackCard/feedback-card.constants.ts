import { I18N_NAMESPACES } from '@/lib/i18n/namespaces.ts';
import type { FeedbackActionKind } from '@/shared/api/app/app-schema.ts';

/** The Feedback card reads the patient file's namespace. */
export const FEEDBACK_NS = I18N_NAMESPACES.patientFile;

/** The Feedback card's copy (`patient-file.md:52–56`; KICKOFF §6.6 Feedback), verbatim. */
export const FEEDBACK_KEYS = {
  title: 'feedback.title',
  log: 'feedback.log',
  typesLabel: 'feedback.typesLabel',
  types: {
    all: 'feedback.types.all',
    visit: 'feedback.types.visit',
    treatment: 'feedback.types.treatment',
  },
  previous: 'feedback.previous',
  next: 'feedback.next',
  emptyTitle: 'feedback.emptyTitle',
  emptySub: 'feedback.emptySub',
  notRated: 'feedback.notRated',
  score: 'feedback.score',
  stars: 'feedback.stars',
  trendUp: 'feedback.trendUp',
  trendDown: 'feedback.trendDown',
  trendSame: 'feedback.trendSame',
  followed: 'feedback.followed',
  appointment: 'feedback.appointment',
  visitWith: 'feedback.visitWith',
  visit: 'feedback.visit',
  noVisit: 'feedback.noVisit',
  noNow: 'feedback.noNow',
  noText: 'feedback.noText',
  nextLabel: 'feedback.nextLabel',
  linkLabel: 'feedback.linkLabel',
  noNext: 'feedback.noNext',
  noLink: 'feedback.noLink',
  files: 'feedback.files',
  actions: 'feedback.actions',
  edit: 'feedback.edit',
  remove: 'feedback.remove',
  actionNeeded: 'feedback.actionNeeded',
  logAction: 'feedback.logAction',
  nextAction: 'feedback.nextAction',
  actionBy: 'feedback.actionBy',
  actionLogged: 'feedback.actionLogged',
  actionKinds: {
    doctor_called: 'feedback.actionKinds.doctor_called',
    asked_revisit: 'feedback.actionKinds.asked_revisit',
    free_review_booked: 'feedback.actionKinds.free_review_booked',
    plan_changed: 'feedback.actionKinds.plan_changed',
    replied_google: 'feedback.actionKinds.replied_google',
    replied_instagram: 'feedback.actionKinds.replied_instagram',
    replied_whatsapp: 'feedback.actionKinds.replied_whatsapp',
    refund_credit: 'feedback.actionKinds.refund_credit',
    other: 'feedback.actionKinds.other',
  } satisfies Record<FeedbackActionKind, string>,
  loadMore: 'feedback.loadMore',
  /** "6 more" (plural). */
  more: 'feedback.more',
  loading: 'feedback.loading',
  removeCheckIn: 'feedback.removeCheckIn',
  removeReview: 'feedback.removeReview',
  checkInRemoved: 'feedback.checkInRemoved',
  reviewRemoved: 'feedback.reviewRemoved',
} as const;

/** The Feedback card's test id — its parts' ids start with it (`feedback-card-toggle`). */
export const FEEDBACK_TEST_ID = 'feedback-card';
