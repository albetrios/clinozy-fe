import { I18N_NAMESPACES } from '@/lib/i18n/namespaces.ts';

/** The Log feedback picker reads the patient file's namespace. */
export const LOG_FEEDBACK_NS = I18N_NAMESPACES.patientFile;

/** The Log feedback picker's copy (H:4406–4409; KICKOFF §6.6 Drawers), verbatim. */
export const LOG_FEEDBACK_KEYS = {
  title: 'logFeedback.title',
  sub: 'logFeedback.sub',
  groups: {
    checkIn: 'logFeedback.groups.checkIn',
    treatment: 'logFeedback.groups.treatment',
    review: 'logFeedback.groups.review',
  },
  consultation: 'logFeedback.consultation',
  after: 'logFeedback.after',
  close: 'logFeedback.close',
  /** Each chip's line on hover (H:4406): what that record holds. */
  hints: {
    consultation: 'logFeedback.hints.consultation',
    google: 'logFeedback.hints.google',
    video: 'logFeedback.hints.video',
    other: 'logFeedback.hints.other',
  },
} as const;

/** The Log feedback picker's test id — its chips' ids start with it. */
export const LOG_FEEDBACK_TEST_ID = 'log-feedback-picker';
