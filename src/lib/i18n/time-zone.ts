/**
 * IANA timezone names — reading and spelling them, with no formatting. It lives in `lib/i18n`, the one
 * place allowed to construct `Intl` formatters (`validate:no-bare-intl`).
 */

/** Whether the runtime knows an IANA zone — a name it cannot read is never the clinic's clock. */
export function isKnownTimeZone(timeZone: string): boolean {
  if (timeZone.trim() === '') return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** `america/new_york` → `America/New_York`: each part of a zone name capitalised. */
const titleCased = (timeZone: string) =>
  timeZone
    .toLowerCase()
    .replace(
      /(^|[/_-])([a-z])/gu,
      (_match, start: string, letter: string) => `${start}${letter.toUpperCase()}`,
    );

/**
 * A known zone in its IANA spelling, whatever the case it was written in (`asia/dubai` →
 * `Asia/Dubai`); a name Intl files under another (`Asia/Kolkata`, which V8 resolves to
 * `Asia/Calcutta`) keeps the name it was given, so it still equals the clinic's. `null` for a
 * name the runtime does not know.
 */
export function normalizedTimeZone(timeZone: string): string | null {
  if (!isKnownTimeZone(timeZone)) return null;
  const resolved = new Intl.DateTimeFormat('en', { timeZone }).resolvedOptions().timeZone;
  if (resolved.toLowerCase() === timeZone.toLowerCase()) return resolved;
  const spelled = titleCased(timeZone);
  const sameZone =
    isKnownTimeZone(spelled) &&
    new Intl.DateTimeFormat('en', { timeZone: spelled }).resolvedOptions().timeZone ===
      resolved;
  return sameZone ? spelled : resolved;
}
