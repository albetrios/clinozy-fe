import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import { requestLanguage, serverSpeaks } from '@/lib/i18n/request-language.ts';

import { AppError } from './AppError.ts';
import { sanitizeServerMessage } from './errorHandler.ts';
import { FRONTEND_ERROR_CODES } from './frontend-error-codes.ts';
import {
  apiErrorReason,
  isClientRefusal,
  isHttpError,
  isRecordChanged,
  isStillInFlight,
} from './HttpError.ts';
import {
  resolveForeignError,
  resolveKnownFrontendError,
  serverWords,
  statusFallbackMessage,
} from './map-frontend-error.ts';
import { readValidationEntries } from './map-validation-errors.ts';

/** Why a file in the upload tray stopped, and whether trying again can help. */
export interface UploadFailure {
  error: unknown;
  /** The app's language when it failed — the one the server's words, if any, were asked in. */
  language: string | undefined;
  /** False for a refusal that would be the same again: the row offers only Remove. */
  canRetry: boolean;
}

/** The uploader's refusals (`uploads-api.ts`) that sending the same file again cannot change. */
const FINAL_CODES: ReadonlySet<string> = new Set([
  FRONTEND_ERROR_CODES.UPLOAD_CONTENT_MISMATCH,
  FRONTEND_ERROR_CODES.UPLOAD_EMPTY,
  FRONTEND_ERROR_CODES.UPLOAD_INVALID_FILE_NAME,
  FRONTEND_ERROR_CODES.UPLOAD_NAME_ENDING,
  FRONTEND_ERROR_CODES.UPLOAD_TOO_LARGE,
  FRONTEND_ERROR_CODES.UPLOAD_TYPE_NOT_ALLOWED,
  FRONTEND_ERROR_CODES.WORKSPACE_SWITCHED,
]);

/** The 4xx that pass by themselves: a session renewed since, a timeout, too many requests. */
const PASSING_REFUSALS: ReadonlySet<number> = new Set([401, 408, 429]);

/** Whether the same file, sent or attached again, can go through. */
function canPass(error: unknown): boolean {
  if (error instanceof AppError) return !FINAL_CODES.has(error.code);
  const reason = apiErrorReason(error);
  if (reason === FRONTEND_ERROR_CODES.WORKSPACE_SWITCHED) return false;
  // A preview of a role: leaving it is all the file waits for.
  if (reason === FRONTEND_ERROR_CODES.VIEW_AS_READ_ONLY) return true;
  // The attach reads the record again, so a change made at the same time passes too.
  if (isStillInFlight(error) || isRecordChanged(error)) return true;
  if (!isClientRefusal(error)) return true;
  return PASSING_REFUSALS.has(error.status);
}

/** What the tray keeps of a failed upload or attach. */
export function uploadFailureOf(error: unknown): UploadFailure {
  return { error, language: requestLanguage(), canRetry: canPass(error) };
}

/**
 * Why a file stopped, in the app's language as it is now — read it at render, so it follows a
 * change of language.
 *
 * @remarks
 * Our own words where we have them. The server's (the refused field's, else its `detail`) only
 * while the app still speaks the language they were asked in and the server has it: elsewhere it
 * answers in English, and the status is said in the app's language instead. A request with no
 * answer reads as out of reach, never "Check whether it went through": Retry cannot store or
 * attach the file twice.
 */
export function uploadFailureMessage({ error, language }: UploadFailure): string {
  // Not the drawers' "Reload …": there is nothing to reload here, Retry does it.
  if (isRecordChanged(error)) {
    return i18n.t(ERRORS_KEYS.frontend.upload.recordChanged, { ns: ERRORS_NS });
  }
  const known = resolveKnownFrontendError(error) ?? resolveForeignError(error);
  if (known) return known;
  if (!isHttpError(error)) return i18n.t(ERRORS_KEYS.api.fallback, { ns: ERRORS_NS });
  const words = readValidationEntries(error.data)[0]?.message ?? serverWords(error);
  const readable = language === requestLanguage() && serverSpeaks(language);
  return words !== undefined && readable && error.status !== 429
    ? sanitizeServerMessage(words, error.status)
    : statusFallbackMessage(error.status);
}
