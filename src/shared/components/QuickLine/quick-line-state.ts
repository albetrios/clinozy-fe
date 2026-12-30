import { type KeyboardEvent, useEffect, useEffectEvent, useState } from 'react';

import type { QuickLineItem, QuickLineProps } from './quick-line.types.ts';

/** One row of the matches list: an item, or the "add as typed" row. */
export type QuickLineRow<TItem> =
  { kind: 'item'; item: QuickLineItem<TItem> } | { kind: 'typed'; name: string };

/**
 * The quick line's state (H:3789–3806): the typed text and what the grammar
 * reads from it, whether the list is open, the active row, Browse — and the
 * keys: ↑ / ↓ move (wrapping), ↵ adds the active row, and adding clears the
 * line and keeps the list open for the next item. While the list loads, ↵ waits: the best match is
 * added when it arrives — never a new name, which only a person who has seen the list can pick.
 */
export function useQuickLineState<TItem, TValues>(
  {
    parse,
    matches,
    typedName,
    onPick,
    onCreate,
    status = 'ready',
  }: Pick<
    QuickLineProps<TItem, TValues>,
    'parse' | 'matches' | 'typedName' | 'onPick' | 'onCreate' | 'status'
  >,
  listId: string,
) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [browsing, setBrowsing] = useState(false);
  const [waiting, setWaiting] = useState(false);

  const parsed = parse(text);
  const searching = parsed.words.length > 0;
  const loading = status === 'loading';
  const typed =
    status === 'ready' && onCreate && typedName ? typedName(parsed.words) : null;
  const found = !loading && (searching || open) ? matches(parsed.words) : [];
  const rows: QuickLineRow<TItem>[] = found.map((item) => ({ kind: 'item', item }));
  if (typed) rows.push({ kind: 'typed', name: typed });
  const current = Math.min(active, Math.max(0, rows.length - 1));

  const add = (row: QuickLineRow<TItem> | undefined, listOpen = true) => {
    if (!row) return;
    const answer =
      row.kind === 'typed'
        ? onCreate?.(row.name, parsed.values)
        : onPick(row.item.data, parsed.values);
    if (answer === false) return;
    setText('');
    setActive(0);
    setOpen(listOpen);
  };

  // The person has not seen the list: only a match that is plainly theirs is added for them, and a
  // list they have left stays closed.
  const settle = useEffectEvent(() => {
    setWaiting(false);
    const [first] = rows;
    const word = parsed.words[0] ?? '';
    if (first?.kind !== 'item') return;
    if (found.length > 1 && !first.item.label.toLowerCase().startsWith(word)) return;
    add(first, open);
  });
  useEffect(() => {
    if (!waiting || loading) return undefined;
    const timer = setTimeout(() => settle(), 0);
    return () => clearTimeout(timer);
  }, [waiting, loading]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const count = rows.length;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (loading) setWaiting(searching);
      else add(rows[current]);
      return;
    }
    if (!count || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    event.preventDefault();
    setOpen(true);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    setActive((current + step + count) % count);
  };

  return {
    text,
    parsed,
    rows,
    current,
    /** Nothing is typed: the rows are suggestions. */
    suggesting: !searching,
    showList: open && rows.length > 0,
    /** What the panel says in place of rows: the list is loading or failed, or nothing matches. */
    notice: open && searching && rows.length === 0 ? status : null,
    browsing,
    setBrowsing,
    setOpen,
    setActive,
    optionId: (index: number) => `${listId}-${index}`,
    add,
    onKeyDown,
    type: (next: string) => {
      setText(next);
      setActive(0);
      setOpen(true);
      setWaiting(false);
    },
    /** Esc: clears a typed line and says so; an empty line is left to close the list. */
    clear: () => {
      if (!text) return false;
      setWaiting(false);
      setText('');
      setActive(0);
      return true;
    },
    /** A frequent chip adds its item with nothing typed. */
    pickFrequent: (item: QuickLineItem<TItem>) => onPick(item.data, parse('').values),
  };
}
