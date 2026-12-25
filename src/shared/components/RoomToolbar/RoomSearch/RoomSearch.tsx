import { useSearch } from '@tanstack/react-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { isEditableElementFocused } from '@/lib/editable-focus.ts';
import { queryOf } from '@/lib/routes/search-params.ts';
import { insideOverlay } from '@/shared/components/DataTable/useTableSelection.ts';
import {
  ROOM_TOOLBAR_KEYS,
  ROOM_TOOLBAR_NS,
  roomToolbarTestIds,
} from '@/shared/components/RoomToolbar/room-toolbar.constants.ts';
import { RoomSearchField } from '@/shared/components/RoomToolbar/RoomSearchField/index.ts';
import { useDataTableUrlState } from '@/shared/hooks/useDataTableUrlState/index.ts';

/** The list search's debounce (KICKOFF §6.0 Timers; S:1540). */
export const ROOM_SEARCH_DEBOUNCE_MS = 300;

/** The list search's longest query — the contract's `q` (S:1540). */
const SEARCH_QUERY_MAX = 80;

/** Props for {@link RoomSearch}. */
export interface RoomSearchProps {
  /** The room's placeholder ("Name, mobile or #ID"). */
  placeholder: string;
  /** The input's accessible name ("Search patients"). */
  label: string;
  /** Test-id prefix — the room's table id. */
  testIdPrefix: string;
  /**
   * Open, the field is 200px (150–220) — or `wide`, the Tasks room's 220px
   * with no upper bound (H:2133).
   */
  width?: 'default' | 'wide';
  /** The "/" key hint inside the open field (default on; the Tasks field draws none, H:2133). */
  keyHint?: boolean;
  /** Placement classes from the toolbar (the phone row's flex and order). */
  className?: string;
}

/** A plain "/" — no modifier, not typed into a field or an open overlay. */
function isSearchShortcut(event: KeyboardEvent): boolean {
  if (event.key !== '/' || event.defaultPrevented) return false;
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  return !(isEditableElementFocused() || insideOverlay(event.target));
}

/**
 * A room list's search (KICKOFF §3.5 List toolbar; H:1087, H:294–298): from
 * `md` a 36px square while empty and unfocused, opening on a click or "/" to
 * 200px (150–220) in 220ms and staying open while it holds text; on a phone
 * always open, 40px, without the "/" hint. Typing reaches the URL's `q` 300ms
 * after the last key — clearing reaches it at once — and a `q` changed
 * elsewhere (Back, a shared link) shows here.
 *
 * @remarks
 * The URL answers late, and answers each query this box wrote: such an answer is never written
 * back over the text, which may have moved on since. A change from elsewhere is adopted, and a
 * query still waiting for its 300ms is dropped with it.
 */
export function RoomSearch({
  placeholder,
  label,
  testIdPrefix,
  width = 'default',
  keyHint = true,
  className,
}: RoomSearchProps) {
  const { t } = useTranslation(ROOM_TOOLBAR_NS);
  const ids = roomToolbarTestIds(testIdPrefix);
  const search: { q?: unknown } = useSearch({ strict: false });
  const applied = queryOf(search.q, SEARCH_QUERY_MAX) ?? '';
  const { patchSearch } = useDataTableUrlState(true);
  const inputRef = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const [text, setText] = useState(applied);
  const [seen, setSeen] = useState(applied);
  /** The queries this box wrote that the URL has not shown yet, oldest first. */
  const [sent, setSent] = useState<readonly string[]>([]);
  /** How many times the box took a `q` from elsewhere: a query typed before the last is dropped. */
  const [adoptions, setAdoptions] = useState(0);
  if (applied !== seen) {
    setSeen(applied);
    // The latest of a repeated query: the URL skips some, and an older one left behind would
    // later pass a change from elsewhere for this box's own.
    const echo = sent.lastIndexOf(applied);
    setSent(echo === -1 ? [] : sent.slice(echo + 1));
    if (echo === -1 && (queryOf(text, SEARCH_QUERY_MAX) ?? '') !== applied) {
      setText(applied);
      setAdoptions(adoptions + 1);
    }
  }
  const write = (query: string) => {
    // Already asked for: the URL would not change, so its answer would never come.
    if (query === (sent.at(-1) ?? applied)) return;
    setSent((before) => [...before, query]);
    patchSearch({ q: query === '' ? undefined : query });
  };
  // The timer fires renders later: it writes with what the box knows then.
  const latest = useRef({ write, adoptions });
  useEffect(() => {
    latest.current = { write, adoptions };
  });

  const onType = (value: string) => {
    setText(value);
    clearTimeout(timer.current);
    const query = queryOf(value, SEARCH_QUERY_MAX) ?? '';
    if (query === '') {
      write('');
      return;
    }
    timer.current = setTimeout(() => {
      if (latest.current.adoptions === adoptions) latest.current.write(query);
    }, ROOM_SEARCH_DEBOUNCE_MS);
  };

  useEffect(() => () => clearTimeout(timer.current), []);

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!isSearchShortcut(event)) return;
    event.preventDefault();
    inputRef.current?.focus();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);

  return (
    <RoomSearchField
      value={text}
      onValueChange={onType}
      placeholder={placeholder}
      label={label}
      width={width}
      keyHint={keyHint}
      maxLength={SEARCH_QUERY_MAX}
      title={t(ROOM_TOOLBAR_KEYS.searchTitle)}
      testId={ids.search}
      inputRef={inputRef}
      className={className}
    />
  );
}
