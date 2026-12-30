/**
 * Minimal client-side CSV export helper. No dependencies — builds a CSV string
 * from rows and triggers a browser download via an object URL.
 */

/**
 * Neutralize CSV / formula injection (OWASP). A cell whose first character is
 * `= + - @`, a tab, or a carriage return is executed as a formula by Excel /
 * Google Sheets / LibreOffice when the file is opened — so user-controlled data
 * (a member's display name or email) could run `=HYPERLINK(...)` to exfiltrate
 * other cells, a DDE command, or a phishing link. Prefixing with an apostrophe
 * makes the spreadsheet read the cell as literal text.
 *
 * A plain negative figure (`-75`, `-75.50`) is a number, not a formula: it runs nothing, and with
 * an apostrophe it is text a sheet leaves out of its sums.
 */
function neutralizeFormula(str: string): string {
  if (/^-\d[\d.]*$/.test(str) && Number.isFinite(Number(str))) return str;
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
}

/**
 * A screen's text without the hidden marks that set its direction — the isolates of
 * `bidi-isolate.ts` and the marks `Intl` writes on a right-to-left page: a spreadsheet shows
 * them as stray characters, and a mark ahead of `=` would hide it from the formula guard.
 */
function withoutDirectionMarks(str: string): string {
  return str.replace(/[\u061C\u200E\u200F\u2066-\u2069]/g, '');
}

/**
 * Escape a single CSV field (formula triggers, then quotes/commas/line breaks). A lone carriage
 * return is a line break too: unquoted, a spreadsheet starts a new row at it, and what follows
 * (`Asha\r=HYPERLINK(...)`) becomes a cell of its own that the formula guard never saw.
 */
function escapeField(value: unknown): string {
  let str: string;
  if (value == null) str = '';
  else if (typeof value === 'string') str = value;
  else if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  )
    str = String(value);
  else str = JSON.stringify(value) ?? '';
  str = neutralizeFormula(withoutDirectionMarks(str));
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Build a CSV string from a header row and data rows.
 *
 * @param headers - Column header labels.
 * @param rows - Each row is an array of cell values aligned to `headers`.
 */
export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(escapeField).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeField).join(','));
  }
  return lines.join('\n');
}

/**
 * Trigger a browser download of CSV content.
 *
 * @param filename - Suggested file name (e.g. `members.csv`).
 * @param content - The CSV string (see {@link toCsv}).
 */
export function downloadCsv(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
