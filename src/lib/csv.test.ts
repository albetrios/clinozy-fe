import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { downloadCsv, toCsv } from './csv.ts';

describe('toCsv', () => {
  it('joins headers and rows with escaped cells', () => {
    expect(
      toCsv(
        ['name', 'email'],
        [
          ['Ada', 'ada@example.com'],
          ['Grace', 'grace@example.com'],
        ],
      ),
    ).toBe('name,email\nAda,ada@example.com\nGrace,grace@example.com');
  });

  it('stringifies null, numbers, booleans, and objects', () => {
    expect(toCsv(['a', 'b', 'c', 'd'], [[null, 42, true, { x: 1 }]])).toBe(
      'a,b,c,d\n,42,true,"{""x"":1}"',
    );
  });

  it('quotes fields containing commas, quotes, or newlines and doubles quotes', () => {
    expect(toCsv(['v'], [['a,b']])).toBe('v\n"a,b"');
    expect(toCsv(['v'], [['say "hi"']])).toBe('v\n"say ""hi"""');
    expect(toCsv(['v'], [['line1\nline2']])).toBe('v\n"line1\nline2"');
  });

  it('quotes a lone carriage return, so what follows it never starts a cell of its own', () => {
    expect(toCsv(['v'], [['Asha\r=1+1']])).toBe('v\n"Asha\r=1+1"');
  });

  it('neutralizes formula-injection prefixes with a leading apostrophe', () => {
    expect(toCsv(['v'], [['=HYPERLINK("http://evil")']])).toBe(
      'v\n"\'=HYPERLINK(""http://evil"")"',
    );
    expect(toCsv(['v'], [['+1']])).toBe("v\n'+1");
    expect(toCsv(['v'], [['-2+3']])).toBe("v\n'-2+3");
    expect(toCsv(['v'], [['-75\n=1+1']])).toBe('v\n"\'-75\n=1+1"');
    expect(toCsv(['v'], [['@cmd']])).toBe("v\n'@cmd");
    // A plain negative-looking name is still readable text, not a formula.
    expect(toCsv(['v'], [['safe']])).toBe('v\nsafe');
  });
});

describe('toCsv — money out stays a number (bug 88)', () => {
  it('writes a negative figure as it is, from a number or from a table’s text', () => {
    expect(toCsv(['amount'], [[500], [-75], [-250.5]])).toBe('amount\n500\n-75\n-250.5');
    expect(toCsv(['amount'], [['-75'], ['-250.50']])).toBe('amount\n-75\n-250.50');
  });

  it('still guards a text that only starts like a figure', () => {
    expect(toCsv(['v'], [['-1-1'], ['-'], ['-1e5'], ['-1,000']])).toBe(
      "v\n'-1-1\n'-\n'-1e5\n\"'-1,000\"",
    );
  });
});

describe('toCsv — text from a right-to-left page', () => {
  it('drops the direction marks, and still guards a formula behind one (bug 93)', () => {
    expect(toCsv(['a'], [['\u2068Riya S.\u2069 · \u2066#12\u2069']])).toBe(
      'a\nRiya S. · #12',
    );
    expect(toCsv(['a'], [['\u2068=1+1\u2069']])).toBe("a\n'=1+1");
    // What `Intl` writes around a date or an amount in Arabic (bug 42).
    expect(toCsv(['a'], [['\u200f29\u200f/12\u200e'], ['\u061c=1+1']])).toBe(
      "a\n29/12\n'=1+1",
    );
  });
});

describe('downloadCsv', () => {
  const createObjectURL = vi.fn(() => 'blob:csv');
  const revokeObjectURL = vi.fn();
  const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click');

  beforeEach(() => {
    vi.resetAllMocks();
    // After the reset, which puts a spy back on the real method: a real anchor
    // click would try to navigate.
    anchorClick.mockImplementation(() => undefined);
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
  });

  afterAll(() => {
    anchorClick.mockRestore();
  });

  it('creates a blob link, clicks it, and cleans everything up', () => {
    downloadCsv('members.csv', 'a,b\n1,2');

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:csv');
    // The temporary anchor never leaks into the document.
    expect(document.querySelector('a[download="members.csv"]')).toBeNull();
  });
});
