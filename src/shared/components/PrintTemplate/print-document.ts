import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

import { ensureNamespace } from '@/lib/i18n/load-namespace.ts';

import {
  PRINT_LANGUAGE,
  PRINT_OPEN_DELAY_MS,
  PRINT_TEMPLATE_NS,
  PRINT_TEMPLATE_TEST_IDS,
} from './print-template.constants.ts';

/** On `<html>` while a document prints: `index.css` then shows only the print host. */
export const PRINTING_ATTRIBUTE = 'data-printing';

/** The print-only host a sheet renders into — never shown on screen (`index.css`). */
const PRINT_HOST_ATTRIBUTE = 'data-print-root';

/** A sheet (`PrintSheet`) — one per print. */
const PRINT_SHEET_SELECTOR = '[data-slot="print-sheet"]';

let cancelCurrent: (() => void) | null = null;
/** The newest print asked for; an older one still loading its copy is dropped. */
let latestTicket = 0;

/**
 * Print one document (KICKOFF §3.5, H:4423): render `sheet` — an
 * `InvoicePrint` or `PrescriptionPrint` — into a print-only host at the end of
 * `<body>`, open the browser's print dialog 260ms later on the next frame, and
 * remove the host on `afterprint`. While it prints, the page is the sheet alone,
 * on A4 with no margins.
 *
 * The host is its own React root, so the sheet gets every record as props; its
 * copy — the `print` namespace in the print language, loaded here first — and
 * formats (`usePrintFormat`) are the papers' own, never the viewer's. A second
 * call replaces a print whose dialog has not opened yet, so a double click
 * prints once. Resolves when the host is gone.
 *
 * It prints exactly ONE sheet (one `PrintSheet`): the sheet's page rules (160)
 * — its named page, the `:first` page with no top margin, the `counter(page)` /
 * `counter(pages)` numbers — assume the print is that sheet alone. A second sheet
 * in the same print would start on a page of its own with no letterhead space and
 * share the first one's page count; print each document by its own call. More than
 * one sheet is reported to the console.
 */
export async function printDocument(sheet: ReactNode): Promise<void> {
  const ticket = ++latestTicket;
  cancelCurrent?.();
  await ensureNamespace(PRINT_LANGUAGE, PRINT_TEMPLATE_NS);
  // A newer print was asked for while this one loaded its copy: it replaces this one.
  if (ticket !== latestTicket) return;
  return new Promise((resolve) => {
    const host = document.createElement('div');
    host.setAttribute(PRINT_HOST_ATTRIBUTE, '');
    host.setAttribute('data-testid', PRINT_TEMPLATE_TEST_IDS.root);
    document.body.append(host);
    const root = createRoot(host);
    flushSync(() => root.render(sheet));
    const sheets = host.querySelectorAll(PRINT_SHEET_SELECTOR).length;
    if (sheets > 1) {
      console.error(
        `printDocument prints one sheet; it was given ${sheets}: page numbers and the letterhead space assume one.`,
      );
    }
    document.documentElement.setAttribute(PRINTING_ATTRIBUTE, '');

    let timer = 0;
    let frame = 0;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      window.cancelAnimationFrame(frame);
      window.removeEventListener('afterprint', finish);
      document.documentElement.removeAttribute(PRINTING_ATTRIBUTE);
      root.unmount();
      host.remove();
      if (cancelCurrent === finish) cancelCurrent = null;
      resolve();
    };
    cancelCurrent = finish;
    window.addEventListener('afterprint', finish);
    timer = window.setTimeout(() => {
      frame = window.requestAnimationFrame(() => {
        try {
          window.print();
        } catch {
          // No print dialog here (an embedded view): nothing will print.
          finish();
        }
      });
    }, PRINT_OPEN_DELAY_MS);
  });
}
