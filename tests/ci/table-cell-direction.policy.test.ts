import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

/*
 * A table cell's truncating line reads in its own direction (lane 15, bugs 136 and 116): on an
 * Arabic page an English bill or treatment name without `dir="auto"` lost its START to the dots
 * ("…tion – 8 sessions"). The shared `TextCell` does it; the cells written by hand beside it
 * drifted, so this scans every table cell file for a `<span>` that truncates text without a
 * direction of its own. Dates and amounts (`tabular-nums`) are left out: they format in the
 * page's language, a separate concern.
 */

const root = process.cwd();

/**
 * Lines that are a translated sentence: they keep the page's direction and isolate their data
 * (`isolateValues`), because a `dir="auto"` line takes the first letter it meets — a date or an
 * amount leading an Arabic translation would turn it left to right (`src/lib/bidi-isolate.ts`).
 * Each entry names its file and a piece of the line's content; both must still exist.
 */
const TRANSLATED_SENTENCES: readonly { file: string; content: string }[] = [
  { file: 'useInvoicesTable.tsx', content: 't(keys.invoices.due' },
  { file: 'useManufacturerColumns.tsx', content: '{medicines(row.original)}' },
  { file: 'PatientCells.tsx', content: 'PERSON_CARD_KEYS.approximate' },
  { file: 'TaskRow.tsx', content: 'APP_KEYS.hiddenForRole' },
  { file: 'TaskRow.tsx', content: 'TASKS_KEYS.row.result' },
  { file: 'TeamCells.tsx', content: 'USERS_KEYS.status.expired' },
];

/** What a span holds up to its closing tag. */
function contentAfter(source: string, tagEnd: number): string {
  const close = source.indexOf('</span>', tagEnd);
  return source.slice(tagEnd, close === -1 ? undefined : close);
}

/** The files that draw table cells: column hooks, `*Cells*` components, the shared Cells, the task row. */
function isCellFile(path: string): boolean {
  if (!path.endsWith('.tsx') || path.endsWith('.test.tsx')) return false;
  const name = path.split('/').at(-1) ?? '';
  return (
    /^use\w*(?:Columns|Table)\.tsx$/.test(name) ||
    /Cells?\b/.test(name) ||
    path.includes('/components/Cells/') ||
    name === 'TaskRow.tsx'
  );
}

function walk(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return walk(path);
    return [path];
  });
}

/** Every `<span …>` opening tag, with its line: `>` ends it only outside `{…}` and `(…)`. */
function spanTags(source: string): { tag: string; line: number; content: string }[] {
  const tags: { tag: string; line: number; content: string }[] = [];
  let from = source.indexOf('<span');
  while (from !== -1) {
    let depth = 0;
    let end = from + 5;
    for (; end < source.length; end += 1) {
      const character = source[end];
      if (character === '{' || character === '(') depth += 1;
      else if (character === '}' || character === ')') depth -= 1;
      else if (character === '>' && depth === 0 && source[end - 1] !== '=') break;
    }
    tags.push({
      tag: source.slice(from, end + 1),
      line: source.slice(0, from).split('\n').length,
      content: contentAfter(source, end + 1),
    });
    from = source.indexOf('<span', end);
  }
  return tags;
}

const isTranslated = (file: string, content: string): boolean =>
  TRANSLATED_SENTENCES.some(
    (entry) => file.endsWith(`/${entry.file}`) && content.includes(entry.content),
  );

function undirectedTruncatingSpans(): string[] {
  const files = walk(join(root, 'src')).filter(isCellFile);
  return files.flatMap((file) =>
    spanTags(readFileSync(file, 'utf8'))
      .filter(
        ({ tag, content }) =>
          /\btruncate\b/.test(tag) &&
          !tag.includes('tabular-nums') &&
          !/\bdir=/.test(tag) &&
          !isTranslated(file, content),
      )
      .map(({ line }) => `${relative(root, file)}:${line}`),
  );
}

describe('table cells read in their own direction', () => {
  it('finds the cell files it guards', () => {
    const files = walk(join(root, 'src')).filter(isCellFile);
    expect(files.length).toBeGreaterThan(20);
  });

  it('gives every truncating text line of a cell `dir="auto"`', () => {
    expect(undirectedTruncatingSpans()).toEqual([]);
  });

  it('names only translated lines that still exist', () => {
    const files = walk(join(root, 'src')).filter(isCellFile);
    for (const entry of TRANSLATED_SENTENCES) {
      const holders = files.filter((file) => file.endsWith(`/${entry.file}`));
      const found = holders.some((file) =>
        spanTags(readFileSync(file, 'utf8')).some(({ content }) =>
          content.includes(entry.content),
        ),
      );
      expect(found, `${entry.file}: ${entry.content}`).toBe(true);
    }
  });

  it('would catch one that does not', () => {
    const tags = spanTags(
      '<span className={cn(\'text-body truncate\', open && \'x\')}>{name}</span>\n<span dir="auto" className="truncate">{b}</span>',
    );
    expect(tags.map(({ tag }) => /\bdir=/.test(tag))).toEqual([false, true]);
  });
});
