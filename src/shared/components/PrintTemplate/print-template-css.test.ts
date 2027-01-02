import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { compile } from 'tailwindcss';
import { describe, expect, it } from 'vitest';

import { PrintSheet, type PrintSheetKind } from './PrintTemplate.tsx';

/** A sheet of `kind`, as the server renders it. */
function sheetMarkup(kind: PrintSheetKind, name = 'A'): string {
  return renderToStaticMarkup(
    createElement(
      PrintSheet,
      {
        kind,
        testId: 'sheet',
        running: { name, number: 'B', date: 'C' },
      } as Parameters<typeof PrintSheet>[0],
      null,
    ),
  );
}

/** The `@page` rules a sheet of `kind` prints with, its page name read as `p`. */
function printPageRules(kind: PrintSheetKind, name = 'A'): string {
  const markup = sheetMarkup(kind, name);
  const rules =
    /<style data-slot="print-page-rules">([\s\S]*?)<\/style>/.exec(markup)?.[1] ?? '';
  const page = /@page ([\w-]+) \{/.exec(rules)?.[1] ?? '';
  return rules.replaceAll(page, 'p').replaceAll('&quot;', '"');
}

/*
 * The print sheets' stylesheet (`print-template.css`) is generated from this
 * folder with Tailwind's DEFAULT theme only, and `src/index.css` leaves the
 * folder out of the main scan (L-54) — so a sheet's token utility
 * (`text-foreground`, `*:border-border-strong`) is generated only because the
 * main stylesheet has it: a screen spells it, or `index.css` lists it in its
 * `@source inline(…)`. Anything else would print unstyled; this holds the
 * sheets to that. It loads after the main stylesheet, so its utilities sit
 * in a layer beneath the main `utilities` — this holds that too.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '../../..');
const require = createRequire(import.meta.url);

/** `print-template.css` as the build generates it, for the given class names. */
async function compilePrintStylesheet(candidates: string[]): Promise<string> {
  const compiler = await compile(readFileSync(join(HERE, 'print-template.css'), 'utf8'), {
    base: HERE,
    loadStylesheet: async (id, base) => {
      const path = id.startsWith('tailwindcss/')
        ? require.resolve(`${id}.css`)
        : join(base, id);
      return { path, base: dirname(path), content: readFileSync(path, 'utf8') };
    },
  });
  return compiler.build(candidates);
}

/** A stylesheet's top-level rules: each one's prelude and its block (empty for a statement). */
function topLevelRules(css: string): { prelude: string; block: string }[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: { prelude: string; block: string }[] = [];
  let depth = 0;
  let start = 0;
  let open = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === ';' && depth === 0) {
      rules.push({ prelude: text.slice(start, index).trim(), block: '' });
      start = index + 1;
    } else if (char === '{') {
      if (depth === 0) open = index;
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        rules.push({
          prelude: text.slice(start, open).trim(),
          block: text.slice(open + 1, index),
        });
        start = index + 1;
      }
    }
  }
  return rules;
}

/** A stylesheet's declarations, each with the preludes of the rules it sits in, outermost first. */
function declarationsIn(css: string): { declaration: string; within: string[] }[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const found: { declaration: string; within: string[] }[] = [];
  const within: string[] = [];
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '{') {
      within.push(text.slice(start, index).trim());
      start = index + 1;
    } else if (char === ';' || char === '}') {
      const declaration = text.slice(start, index).trim();
      if (declaration) found.push({ declaration, within: [...within] });
      if (char === '}') within.pop();
      start = index + 1;
    }
  }
  return found;
}

/** The source files under `dir`, tests and this folder left out where asked. */
function sources(dir: string, skip?: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (path === skip) return [];
    if (statSync(path).isDirectory()) return sources(path, skip);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/**
 * The utilities a sheet's class strings name without an arbitrary value —
 * `text-foreground`, `*:border-border` — from its string literals, less the
 * values of attributes other than `className` (`data-slot="print-sheet"`).
 * An arbitrary value (`w-[210mm]`) needs no theme, so it is not listed.
 */
function utilitiesIn(source: string): string[] {
  const classStrings = source.replace(/(?<!className)="[^"\n]*"/g, '');
  const literals = classStrings.match(/'[^'\n]*'|"[^"\n]*"|`[^`]*`/g) ?? [];
  return literals
    .flatMap((literal) => literal.slice(1, -1).split(/\s+/))
    .filter((word) => /^(?:\*:)?[a-z]+(?:-[a-z0-9]+)+$/.test(word));
}

/** Utilities the default theme generates by itself — no app token behind them. */
const THEME_FREE = new Set([
  'border-separate',
  'border-spacing-0',
  'border-t',
  'border-b',
  'table-fixed',
  'table-row-group',
  'break-inside-avoid',
  'break-after-avoid',
  'box-content',
  'inline-block',
  'whitespace-nowrap',
  'whitespace-pre',
  'wrap-anywhere',
  'overflow-hidden',
  'text-start',
  'text-end',
  'text-center',
  'font-bold',
  'items-center',
  'justify-between',
  'flex-col',
  'w-full',
  'w-min',
]);

/** The utility without its `*:` variant. */
const baseOf = (utility: string) => utility.replace(/^\*:/, '');

describe('the print sheets’ stylesheet', () => {
  // The sheets themselves: their components carry every class the stylesheet needs.
  const sheets = sources(HERE)
    .filter((file) => file.endsWith('.tsx'))
    .map((file) => ({
      file: relative(SRC, file),
      utilities: utilitiesIn(readFileSync(file, 'utf8')),
    }));
  // What the main stylesheet is generated from: the screens, and index.css's own list.
  const mainSources = [
    ...sources(SRC, HERE).map((file) => readFileSync(file, 'utf8')),
    readFileSync(join(SRC, 'index.css'), 'utf8'),
  ].join('\n');
  const spelled = (utility: string) => {
    const escaped = utility.replace(/[*]/g, '\\*');
    return new RegExp(`(?<![\\w-])${escaped}(?![\\w-])`).test(mainSources);
  };

  it('reads the sheets it guards', () => {
    expect(sheets.map((sheet) => sheet.file)).toEqual(
      expect.arrayContaining([
        'shared/components/PrintTemplate/PrintTemplate.tsx',
        'shared/components/PrintTemplate/InvoicePrint/InvoicePrint.tsx',
        'shared/components/PrintTemplate/PrescriptionPrint/PrescriptionPrint.tsx',
        'shared/components/PrintTemplate/PurchaseOrderPrint/PurchaseOrderPrint.tsx',
      ]),
    );
    const named = sheets.flatMap((sheet) => sheet.utilities);
    expect(named).toContain('text-foreground');
    expect(named).toContain('*:border-border-strong');
  });

  it('lays its utilities beneath the screens’ own, so a drawer keeps its width', async () => {
    // The main stylesheet's layer order is tailwindcss's own statement.
    const order = /@layer ([\w\s,-]+);/
      .exec(readFileSync(require.resolve('tailwindcss/index.css'), 'utf8'))?.[1]
      ?.split(',')
      .map((name) => name.trim());
    expect(order?.indexOf('components')).toBeLessThan(order?.indexOf('utilities') ?? -1);

    const rules = topLevelRules(await compilePrintStylesheet(['w-full', 'mt-[1.1mm]']));
    // No style outside a layer (`@property` only registers a property): an
    // unlayered `.w-full` outranked a record drawer's `md:w-[min(840px,…)]`
    // and filled the viewport.
    expect(rules.filter((rule) => !/^@(?:layer|property)\b/.test(rule.prelude))).toEqual(
      [],
    );
    const components = rules.find((rule) => rule.prelude === '@layer components');
    expect(components?.block).toMatch(/\.w-full\s*\{\s*width:\s*100%;/);
    expect(components?.block).toMatch(
      /\.mt-\\\[1\\\.1mm\\\]\s*\{\s*margin-top:\s*1\.1mm;/,
    );
  });

  it('uses a token utility only where the main stylesheet has it', () => {
    const printOnly = sheets.flatMap(({ file, utilities }) =>
      utilities
        .filter((utility) => !THEME_FREE.has(baseOf(utility)))
        .filter((utility) => !spelled(utility))
        .map((utility) => `${file}: ${utility}`),
    );
    expect(printOnly).toEqual([]);
  });
});

describe('the printed pages (160)', () => {
  it('generates a box that no page break cuts, and a sheet whose page holds its spaces', async () => {
    const css = await compilePrintStylesheet([
      'break-inside-avoid',
      'pt-(--print-top)',
      'ps-(--print-start)',
      'w-(--print-width)',
    ]);
    expect(css).toMatch(/\.break-inside-avoid\s*\{\s*break-inside:\s*avoid;/);
    expect(css).toMatch(
      /\.pt-\\\(--print-top\\\)\s*\{\s*padding-top:\s*var\(--print-top\);/,
    );
  });

  it('drops the sheet’s own letterhead padding on paper only where the browser has named pages', async () => {
    // Safari has neither named pages nor page margin boxes: it ignores the sheet's `@page` rules,
    // so the sheet must keep its padding there — page 1 below the letterhead, as before.
    const sheetClasses =
      /<section[^>]*class="([^"]*)"/.exec(sheetMarkup('prescription'))?.[1] ?? '';
    const printClasses = sheetClasses
      .split(/\s+/)
      .filter((name) => name.includes('print:'));
    expect(printClasses.length).toBeGreaterThan(0);
    // The sheet's own rules — not Tailwind's `@property --tw-content` registration for `::before`.
    const declarations = declarationsIn(
      await compilePrintStylesheet(printClasses),
    ).filter(({ within }) => within.some((rule) => rule.startsWith('.')));
    expect(declarations.map(({ declaration }) => declaration)).toEqual(
      expect.arrayContaining([
        'padding-top: 0px',
        'min-height: 0px',
        'width: auto',
        // Every page's bottom room: the sheet's bottom padding, repeated on each page.
        'padding-bottom: var(--print-bottom)',
        'box-decoration-break: clone',
        // The first page's letterhead space: a space before the content, once.
        'height: var(--print-top)',
        // No white over the margin boxes: the page number reaches left of the right margin.
        'background-color: transparent !important',
      ]),
    );
    // Every print-only declaration of the sheet sits inside `@supports (page: a)`.
    for (const { declaration, within } of declarations) {
      expect({
        declaration,
        gated: within.some((rule) => /^@supports \(page:\s*a\)$/.test(rule)),
      }).toEqual({
        declaration,
        gated: true,
      });
      expect(within).toContain('@media print');
    }
    // The space is a `::before`, the padding's cloned top stays 0: nothing doubles a later page's top.
    const space = declarations.find(
      ({ declaration }) => declaration === 'height: var(--print-top)',
    );
    expect(space?.within.some((rule) => rule.endsWith('::before'))).toBe(true);
    // The inline start stays the sheet's own padding on paper: Chrome drops every CSS page margin
    // when its Margins choice is not Default, so page 1 must not lean on one.
    expect(
      declarations.filter(({ declaration }) =>
        /^padding(?:-inline-start|-left|-inline)?:/.test(declaration),
      ),
    ).toEqual([]);
  });

  it('shortens a long name in the running line itself: Chromium ignores overflow in a margin box', () => {
    const rules = printPageRules('invoice', 'A very long name '.repeat(20));
    const [, topLeft = ''] = /@page p \{[\s\S]*?@top-left \{([^}]*)\}/.exec(rules) ?? [];
    const [, line = ''] = /content: "([^"]*)"/.exec(topLeft) ?? [];
    // 47 characters of the name, then the ellipsis: the number, the date and "(continued)" stay.
    expect(line).toBe(
      'A very long name A very long name A very long n… · B · C (continued)',
    );
    // No declaration that would only pretend to cut it.
    expect(topLeft).not.toMatch(/overflow|text-overflow/);
  });

  /** A page rule's margins in millimetres: [top, right, bottom, left]. */
  const margins = (rules: string, selector: string) => {
    const block = rules.slice(rules.indexOf(`${selector} {`));
    const [, all = ''] = /\n {2}margin: ([^;]+);/.exec(block) ?? [];
    return all.split(' ').map((value) => Number.parseFloat(value));
  };

  it.each([
    ['prescription', 42.3, 19, 178.1],
    ['invoice', 38.1, 23.3, 169.5],
    ['purchaseOrder', 38.1, 23.3, 169.5],
  ] as const)(
    'leaves the %s letterhead space on every page after the first, the inline start to the sheet',
    (kind: PrintSheetKind, letterhead, start, width) => {
      const rules = printPageRules(kind);
      const [top = 0, right = 0, bottom = -1, left = -1] = margins(rules, '@page p');
      // Every page after the first: the letterhead space, then the running line's band.
      expect(top).toBeGreaterThan(letterhead);
      expect(top - letterhead).toBeLessThanOrEqual(10);
      // No page has a bottom margin: the sheet's cloned bottom padding holds the room.
      expect(bottom).toBe(0);
      // No left margin: the sheet's own inline start padding holds it, under every Margins choice.
      expect(left).toBe(0);
      // The right margin is the room right of the content box: the page number's box.
      expect(Number((start + width + right).toFixed(3))).toBe(210);
      // The running line starts at the inline start, by its box's padding.
      const [, topLeft = ''] = /@top-left \{([^}]*)\}/.exec(rules) ?? [];
      expect(topLeft).toContain(`padding-left: ${start}mm;`);
      expect(rules).toContain('size: A4;');
    },
  );

  it.each(['prescription', 'invoice', 'purchaseOrder'] as const)(
    'gives the %s’s first page no top and no bottom margin, so Chrome offers no header or footer',
    (kind: PrintSheetKind) => {
      // Chrome's print dialog offers "Headers and footers" (on by default: date, title, address)
      // whenever page 1's CSS margin at the top or the bottom is more than 0 — over the letterhead.
      const rules = printPageRules(kind);
      const [, first = ''] = /@page p:first \{([\s\S]*?)\n\}/.exec(rules) ?? [];
      expect(first).toMatch(/\n {2}margin-top: 0;/);
      expect(first).toMatch(/\n {2}margin-bottom: 0;/);
      // Its letterhead space and bottom room are the sheet's own instead.
      const sheet = sheetMarkup(kind);
      expect(sheet).toMatch(/--print-top:\s*(?:42\.3|38\.1)mm/);
      const [, bottomRoom = '0'] = /--print-bottom:\s*([\d.]+)mm/.exec(sheet) ?? [];
      expect(Number(bottomRoom)).toBeGreaterThanOrEqual(10);
    },
  );

  it('numbers the pages in a side margin box, which the first page has too', () => {
    const rules = printPageRules('prescription');
    expect(rules).toMatch(
      /@page p \{[\s\S]*?@right-bottom \{ content: counter\(page\) "\/" counter\(pages\);/,
    );
    // No box in a bottom margin: there is none on the first page.
    expect(rules).not.toMatch(/@bottom-/);
  });

  it.each([
    ['prescription', 19, 178.1],
    ['invoice', 23.3, 169.5],
    ['purchaseOrder', 23.3, 169.5],
  ] as const)(
    'ends the %s’s page number at the same place under every Margins choice, on one line',
    (kind: PrintSheetKind, start, width) => {
      const rules = printPageRules(kind);
      const [, box = ''] =
        /@page p \{[\s\S]*?@right-bottom \{([^}]*)\}/.exec(rules) ?? [];
      // Each declaration as `property: value`, read by name — no pattern built from a name.
      const declarations = new Map(
        box
          .split(';')
          .map((part) => part.trim().split(': '))
          .filter((pair): pair is [string, string] => pair.length === 2),
      );
      const length = (property: string) => {
        const value = declarations.get(property);
        return value?.endsWith('mm') ? Number.parseFloat(value) : Number.NaN;
      };
      // Right-aligned against the paper's right edge, which is the box's right edge whatever the
      // page's right margin is (Default 12.9 or 17.2mm, Minimum 4.23mm, None 0): the number ends
      // at 210mm less the padding under all three. A left-aligned number started 1mm right of the
      // margin's start, so under Minimum it sat at 206.8–210.9mm, off the paper.
      expect(box).toMatch(/text-align: right;/);
      expect(box).not.toMatch(/padding-left/);
      expect(box).toMatch(/white-space: nowrap;/);
      // Under Default a one-digit "n/N" (2.9mm Arial: 4.03mm) starts 1mm right of the content
      // box, where it always printed (Rx 198.1mm, a bill 193.9mm).
      const end = 210 - length('padding-right');
      expect(end - 4.03).toBeCloseTo(start + width + 1, 1);
      expect(end).toBeLessThanOrEqual(209);
      // The box reaches left into the page, so even with no right margin it holds "100/100"
      // (10.5mm) on one line: Chromium wraps a margin box's text that does not fit, nowrap or not
      // ("10/13" printed as "10/1" over "3").
      expect(-length('margin-left') - length('padding-right')).toBeGreaterThanOrEqual(
        10.5,
      );
      // A page's content is painted over its margin boxes: no white there to hide that part.
      expect(rules).toContain(
        '@media print { html[data-printing] body { background: transparent; } }',
      );
    },
  );

  it('leaves the paper’s default page for anything that is not a sheet', () => {
    const css = readFileSync(join(SRC, 'index.css'), 'utf8');
    expect(css).toMatch(/@media print\s*\{\s*@page\s*\{\s*size:\s*A4;\s*margin:\s*0;/);
  });
});
