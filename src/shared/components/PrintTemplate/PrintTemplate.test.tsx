import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';

import i18n from '@/lib/i18n/i18n.ts';
import { ensureNamespace } from '@/lib/i18n/load-namespace.ts';

import { PRINT_TEMPLATE_TEST_IDS, runningName } from './print-template.constants.ts';
import { PrintBox, PrintField, PrintFooter, PrintSheet } from './PrintTemplate.tsx';

const organization = { name: 'Glow Dental Studio', specialties: ['dental' as const] };
const branch = { phone: '+917490020098', gstNumber: '24AAKFC4821M2Z5' };
const running = { name: 'ASHA PATEL', number: 'INV-787', date: '01/01/2027' };

/** The sheet's own page rules, as the browser reads them when it prints. */
const pageRulesOf = (container: HTMLElement) =>
  container.querySelector('style[data-slot="print-page-rules"]')?.textContent ?? '';

function Sheet() {
  return (
    <PrintSheet kind="invoice" testId="demo-print" running={running}>
      <PrintBox title="Invoice Details" titleClassName="pb-[1.6mm]">
        <dl>
          <PrintField label="Invoice #:" value="INV-787" strong />
        </dl>
      </PrintBox>
      <PrintFooter kind="invoice" organization={organization} branch={branch} />
    </PrintSheet>
  );
}

describe('PrintSheet', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('is an A4 sheet in the print language, its content box clear of the letterhead', () => {
    render(<Sheet />);
    const sheet = screen.getByTestId('demo-print');
    expect(sheet).toHaveAttribute('lang', 'en');
    expect(sheet).toHaveAttribute('dir', 'ltr');
    // On screen (the preview) the sheet draws the page itself: A4, the letterhead space above.
    expect(sheet).toHaveClass(
      'min-h-[297mm]',
      'w-[210mm]',
      'pt-(--print-top)',
      'ps-(--print-start)',
    );
    expect(sheet.style.getPropertyValue('--print-top')).toBe('38.1mm');
    expect(sheet.style.getPropertyValue('--print-start')).toBe('23.3mm');
    // On paper, where the browser has named pages, the page's top margin holds that space after
    // the first page; page 1 has a space before the content, every page the cloned bottom room,
    // and the inline start stays the sheet's own padding (160) — so page 1 prints where it always
    // did even when Chrome's Margins choice drops every CSS page margin.
    expect(sheet).toHaveClass(
      'supports-[page:a]:print:min-h-0',
      'supports-[page:a]:print:w-auto',
      'supports-[page:a]:print:pt-0',
      'supports-[page:a]:print:pb-(--print-bottom)',
      'supports-[page:a]:print:box-decoration-clone',
      'supports-[page:a]:print:before:h-(--print-top)',
    );
    expect(sheet).not.toHaveClass('supports-[page:a]:print:p-0');
    expect(sheet.className).not.toMatch(/print:(?:p|ps|px)-0\b/);
    expect(sheet.style.getPropertyValue('--print-bottom')).toBe('12mm');
    expect(sheet.firstElementChild).toHaveClass('w-(--print-width)');
    expect(sheet.style.getPropertyValue('--print-width')).toBe('169.5mm');
  });

  it('leaves the prescription its own letterhead space', () => {
    const { container } = render(
      <PrintSheet kind="prescription" testId="rx-sheet" running={running}>
        <p>Rx</p>
      </PrintSheet>,
    );
    const sheet = screen.getByTestId('rx-sheet');
    expect(sheet.style.getPropertyValue('--print-top')).toBe('42.3mm');
    expect(sheet.style.getPropertyValue('--print-start')).toBe('19mm');
    expect(sheet.style.getPropertyValue('--print-width')).toBe('178.1mm');
    // Page 1 has no top margin (no Chrome header there): the sheet's own space holds it.
    expect(pageRulesOf(container)).toMatch(
      /:first\s*\{\s*margin-top:\s*0;\s*margin-bottom:\s*0;/,
    );
    expect(pageRulesOf(container)).toMatch(/\{\s*size: A4;\s*margin: 50\.3mm /);
  });

  it('pairs a label with its value, the value in bold when asked', () => {
    render(<Sheet />);
    expect(screen.getByText('Invoice #:').tagName).toBe('DT');
    expect(screen.getByText('INV-787')).toHaveClass('font-bold');
  });

  it('prints English whatever language the screen is in (Q-X2)', async () => {
    await ensureNamespace('de', 'common');
    await i18n.changeLanguage('de');
    render(<Sheet />);
    expect(screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.footer)).toHaveTextContent(
      'Thank you for choosing Glow Dental Studio for your dental care needs',
    );
  });

  it('has no axe violations', async () => {
    const { container } = render(<Sheet />);
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('PrintSheet pages (160)', () => {
  it('names its own page, so another sheet on the screen cannot set its margins', () => {
    const { container } = render(<Sheet />);
    const page = screen.getByTestId('demo-print').style.getPropertyValue('page');
    expect(page).toMatch(/^print-sheet-[\w-]+$/);
    expect(pageRulesOf(container)).toContain(`@page ${page} {`);
    expect(pageRulesOf(container)).toContain(`@page ${page}:first {`);
  });

  it('repeats the name, the number and the date on every page after the first', () => {
    const { container } = render(<Sheet />);
    const rules = pageRulesOf(container);
    const [every = '', first = ''] = rules.split(':first');
    expect(every).toContain('content: "ASHA PATEL · INV-787 · 01/01/2027 (continued)"');
    // The first page names them in its boxes: no running line there.
    expect(first).toMatch(/@top-left\s*\{\s*content:\s*none;/);
  });

  it('numbers every page n/total — 1/1 on a page alone', () => {
    const rules = pageRulesOf(render(<Sheet />).container);
    expect(rules).toMatch(
      /@right-bottom\s*\{\s*content:\s*counter\(page\) "\/" counter\(pages\);/,
    );
  });

  it('shortens a long name so the running line keeps its number, date and "(continued)"', () => {
    // Chromium ignores `overflow` / `text-overflow` in a page margin box: a ~124-character name
    // ran the line off the paper's edge.
    const name = `${'Venkatanarasimharajuvaripeta Subrahmanyeswara '.repeat(2)}Lakshmi Chakravarthula`;
    const { container } = render(
      <PrintSheet
        kind="purchaseOrder"
        testId="po-sheet"
        running={{ name, number: 'PO #7', date: '01/01/2027' }}
      >
        <p>PO</p>
      </PrintSheet>,
    );
    const [, line = ''] =
      /@top-left \{ content: "([^"]*)"/.exec(pageRulesOf(container)) ?? [];
    expect(line).toBe(`${runningName(name)} · PO #7 · 01/01/2027 (continued)`);
    expect(line).toMatch(/^Venkatanarasimharajuvaripeta Subrahmanyeswara V…/);
    expect(line.length).toBeLessThanOrEqual(
      48 + ' · PO #7 · 01/01/2027 (continued)'.length,
    );
  });

  it('keeps a quote or a closing tag in a name inside its CSS string', () => {
    const { container } = render(
      <PrintSheet
        kind="prescription"
        testId="rx-sheet"
        running={{ name: 'Ann "Bo" \\ </style>\nX', number: '#8', date: '01/01/2027' }}
      >
        <p>Rx</p>
      </PrintSheet>,
    );
    const rules = pageRulesOf(container);
    expect(rules).toContain(
      'content: "Ann \\"Bo\\" \\\\ \\3c /style\\3e \\a X · #8 · 01/01/2027 (continued)";',
    );
  });
});

describe('the draft mark on paper (160)', () => {
  it('repeats on every page inside its content area, never into the band or the bottom room', () => {
    render(
      <PrintSheet kind="prescription" testId="rx-sheet" running={running} mark="DRAFT">
        <p>Rx</p>
      </PrintSheet>,
    );
    const mark = screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.draftMark);
    expect(mark).toHaveClass(
      'print:fixed!',
      'print:bottom-auto!',
      'print:h-(--print-mark)!',
    );
    // A page after the first: 297 less the letterhead (42.3), the running line's band (8) and
    // the bottom room (12).
    expect(screen.getByTestId('rx-sheet').style.getPropertyValue('--print-mark')).toBe(
      '234.7mm',
    );
  });
});

describe('runningName (160)', () => {
  const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}';
  const flag = '\u{1F1EE}\u{1F1F3}';
  const doctor = '\u{1F469}\u{1F3FD}\u200D\u2695\uFE0F';

  it('keeps a name of up to 48 Latin characters whole', () => {
    expect(runningName('ASHA PATEL')).toBe('ASHA PATEL');
    expect(runningName(`  ${'a'.repeat(48)} `)).toBe('a'.repeat(48));
  });

  it('cuts a longer one to 48 characters, the last an ellipsis', () => {
    const short = runningName('b'.repeat(49));
    expect(short).toBe(`${'b'.repeat(47)}…`);
    expect(Array.from(short)).toHaveLength(48);
  });

  it('cuts between graphemes, never inside an accented letter or an emoji', () => {
    // "é" as e + a combining acute, and a family emoji of four people: one grapheme each.
    const accent = 'e\u0301';
    expect(runningName(accent.repeat(60))).toBe(`${accent.repeat(47)}…`);
    expect(runningName(`${'c'.repeat(45)}${family}${'d'.repeat(5)}`)).toBe(
      `${'c'.repeat(45)}${family}…`,
    );
    // The emoji would take the ellipsis' place: it goes whole, never half of it.
    expect(runningName(`${'c'.repeat(46)}${family}${'d'.repeat(5)}`)).toBe(
      `${'c'.repeat(46)}…`,
    );
  });

  // A wide grapheme (a CJK or full-width letter, an emoji) prints about twice as wide as a Latin
  // letter: 48 of them ran the running line to 205.7mm (CJK) and 209.7mm (emoji) of 210.
  it.each([
    ['CJK letters', '鑫'],
    ['Hangul syllables', '한'],
    ['full-width Latin letters', 'Ｗ'],
    ['family emoji', family],
    ['flags', flag],
    ['emoji with a skin tone', doctor],
    ['keycaps', '1\uFE0F\u20E3'],
  ])('counts %s as two: 23 of them, then the ellipsis', (_, wide) => {
    expect(runningName(wide.repeat(24))).toBe(wide.repeat(24));
    expect(runningName(wide.repeat(60))).toBe(`${wide.repeat(23)}…`);
    expect(runningName(wide.repeat(25))).toBe(`${wide.repeat(23)}…`);
  });

  it('counts a mixed name by its width: a wide grapheme two, any other one', () => {
    // 10 Latin + 10 CJK (20) + 10 emoji (20) = 50 > 48: cut at 47, the last emoji dropped.
    const mixed = `${'a'.repeat(10)}${'鑫'.repeat(10)}${family.repeat(10)}`;
    expect(runningName(mixed)).toBe(
      `${'a'.repeat(10)}${'鑫'.repeat(10)}${family.repeat(8)}…`,
    );
    // 20 + 14 × 2 = 48: whole.
    expect(runningName(`${'b'.repeat(20)}${'Ｗ'.repeat(14)}`)).toBe(
      `${'b'.repeat(20)}${'Ｗ'.repeat(14)}`,
    );
    // An accented Latin, Devanagari or Tamil grapheme is one.
    expect(runningName('क्ष'.repeat(48))).toBe('क्ष'.repeat(48));
  });

  it('leaves no space before the ellipsis', () => {
    expect(runningName(`${'e'.repeat(46)} ${'f'.repeat(10)}`)).toBe(`${'e'.repeat(46)}…`);
  });
});

describe('PrintBox', () => {
  it('is never cut in the middle by a page break (160)', () => {
    render(<PrintBox title="Advice">Keep the skin moist</PrintBox>);
    expect(screen.getByText('Advice').parentElement).toHaveClass('break-inside-avoid');
  });
});

describe('PrintFooter', () => {
  it('stays whole on one page (160)', () => {
    render(<Sheet />);
    expect(screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.footer)).toHaveClass(
      'break-inside-avoid',
    );
  });

  it("thanks the organization for its specialty and gives the branch's phone and GSTIN", () => {
    render(<Sheet />);
    const footer = screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.footer);
    expect(footer).toHaveTextContent(
      'Thank you for choosing Glow Dental Studio for your dental care needs',
    );
    expect(footer).toHaveTextContent(
      'For any queries, please contact us at +91 74900 20098',
    );
    expect(footer).toHaveTextContent('GSTIN 24AAKFC4821M2Z5');
    expect(footer).not.toHaveTextContent('Cresence Skin');
  });

  it('says nothing of a number a branch does not have (44)', () => {
    render(
      <PrintFooter
        kind="prescription"
        organization={{ name: 'Cresence Skin', specialties: ['skin'] }}
        branch={{ phone: '', gstNumber: null }}
      />,
    );
    expect(screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.footer)).not.toHaveTextContent(
      'contact us',
    );
  });

  it('thanks a Medical customer for their medicine needs', () => {
    render(
      <PrintFooter
        kind="invoice"
        organization={{ name: 'Cresence Skin', specialties: ['skin'] }}
        branch={branch}
        medical
      />,
    );
    expect(screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.footer)).toHaveTextContent(
      'Thank you for choosing Cresence Skin for your medicine needs',
    );
  });

  it('leaves the GSTIN out for a branch without one, and falls back to general care', () => {
    render(
      <PrintFooter
        kind="prescription"
        organization={{ name: 'Family Clinic', specialties: [] }}
        branch={{ phone: '+917490020097', gstNumber: null }}
      />,
    );
    const footer = screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.footer);
    expect(footer).toHaveTextContent(
      'Thank you for choosing Family Clinic for your health care needs',
    );
    expect(footer).not.toHaveTextContent('GSTIN');
  });
});
