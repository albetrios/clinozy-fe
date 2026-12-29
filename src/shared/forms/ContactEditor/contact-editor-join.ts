import type {
  ContactEditorHandle,
  ContactEditorPhone,
  ContactEditorValue,
} from './contact-editor-value.ts';

/** Two edits of one contact, and what both started from. */
export interface ContactEdits {
  /** What this form opened on. */
  base: ContactEditorValue;
  /** As typed here. */
  mine: ContactEditorValue;
  /** As someone else saved it meanwhile. */
  theirs: ContactEditorValue;
}

/** One list's two edits. */
interface ListEdits<TRow> {
  base: readonly TRow[];
  mine: readonly TRow[];
  theirs: readonly TRow[];
}

/** A field changed here stays; one left alone takes the other's value. */
const joinField = <T>({ base, mine, theirs }: { base: T; mine: T; theirs: T }): T =>
  mine === base ? theirs : mine;

/**
 * A list's two edits: the rows typed here in their places, without what the other side removed,
 * then what it added. An empty row is one still being typed and stays. A list left alone here is
 * the other side's, order and all.
 */
function joinList<TRow>(
  { base, mine, theirs }: ListEdits<TRow>,
  idOf: (row: TRow) => string,
): TRow[] {
  const ids = (rows: readonly TRow[]) => rows.map(idOf);
  if (ids(mine).join('\n') === ids(base).join('\n')) return [...theirs];
  const inBase = new Set(ids(base));
  const inMine = new Set(ids(mine));
  const inTheirs = new Set(ids(theirs));
  const kept = mine.filter((row) => {
    const id = idOf(row);
    return id === '' || !inBase.has(id) || inTheirs.has(id);
  });
  const added = theirs.filter((row) => !inBase.has(idOf(row)) && !inMine.has(idOf(row)));
  return [...kept, ...added];
}

const numberOf = (row: ContactEditorPhone) => row.digits;
const handleOf = (row: ContactEditorHandle) => row.handle.trim();

/** A row typed here too that the other side saved is a saved one now. */
const asSaved = <TRow extends { stored?: string }>(row: TRow, there: TRow): TRow =>
  there.stored === undefined ? row : { ...row, stored: there.stored };

function joinHandles(edits: ListEdits<ContactEditorHandle>): ContactEditorHandle[] {
  return joinList(edits, handleOf).map((row) => {
    const there = edits.theirs.find((saved) => handleOf(saved) === handleOf(row));
    return there ? asSaved(row, there) : row;
  });
}

/** The numbers: each one's WhatsApp mark is a field of its own, and so is which one is first. */
function joinPhones(edits: ListEdits<ContactEditorPhone>): ContactEditorPhone[] {
  const { base, mine, theirs } = edits;
  const rowIn = (rows: readonly ContactEditorPhone[], digits: string) =>
    rows.find((row) => row.digits === digits);
  const rows = joinList(edits, numberOf).map((row) => {
    const [was, here, there] = [base, mine, theirs].map((side) =>
      rowIn(side, row.digits),
    );
    if (!there) return row;
    const saved = asSaved(row, there);
    if (!(was && here)) return saved;
    const whatsapp = joinField({
      base: was.whatsapp,
      mine: here.whatsapp,
      theirs: there.whatsapp,
    });
    return { ...saved, whatsapp };
  });
  // Each side removed the other's last number: the row asks for one.
  if (rows.length === 0) return [{ digits: '', whatsapp: true }];
  const indexOf = (first: ContactEditorPhone | undefined) =>
    rows.findIndex((row) => row.digits === first?.digits);
  const pickedHere = mine[0]?.digits === base[0]?.digits ? -1 : indexOf(mine[0]);
  const primary = Math.max(pickedHere === -1 ? indexOf(theirs[0]) : pickedHere, 0);
  return [...rows.slice(primary, primary + 1), ...rows.filter((_, at) => at !== primary)];
}

/**
 * This form's edits over a contact someone else saved meanwhile (bug 14): every field changed here
 * stays as typed and every other takes the saved value; the numbers, the handles and the
 * preferences keep both sides' additions and both sides' removals. The main number is the one
 * picked here, else theirs. Nothing is dropped to fit a list's most — `contactProblemsOf` says so.
 *
 * @remarks
 * A row is known by its value (a number's digits, a trimmed handle, a tag), so a number edited
 * here is one removed and one added: edited on both sides, both new numbers stay to choose from.
 * A number the other side removed goes even when only its WhatsApp mark was changed here.
 */
export function joinContactEdits({
  base,
  mine,
  theirs,
}: ContactEdits): ContactEditorValue {
  const field = <K extends 'firstName' | 'lastName' | 'defaultChannel'>(key: K) =>
    joinField<ContactEditorValue[K]>({
      base: base[key],
      mine: mine[key],
      theirs: theirs[key],
    });
  return {
    firstName: field('firstName'),
    lastName: field('lastName'),
    phones: joinPhones({ base: base.phones, mine: mine.phones, theirs: theirs.phones }),
    instagram: joinHandles({
      base: base.instagram,
      mine: mine.instagram,
      theirs: theirs.instagram,
    }),
    defaultChannel: field('defaultChannel'),
    preferences: joinList(
      { base: base.preferences, mine: mine.preferences, theirs: theirs.preferences },
      (tag) => tag,
    ),
  };
}
