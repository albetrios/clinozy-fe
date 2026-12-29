import i18n from './i18n.ts';

/**
 * The language a request asks clinozy-be to answer in: the app's, not the browser's. The server
 * words its error `detail` in it (en and es; any other falls back to English).
 */
export function requestLanguage(): string | undefined {
  return i18n.language || i18n.resolvedLanguage; // NOSONAR(S6606): an empty language falls back too
}
