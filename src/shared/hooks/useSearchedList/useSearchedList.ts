import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react';

/**
 * Where the answer to the words **as typed** stands: nothing is asked for them (`idle` — an empty
 * box, or fewer letters than the search takes), it is on its way (`waiting` — the debounce or the
 * request), it is on screen (`answered`), or it failed (`failed`).
 */
export type SearchAnswer = 'idle' | 'waiting' | 'answered' | 'failed';

/** The {@link SearchAnswer} of a debounced query that keeps its last rows (`keepPreviousData`). */
export function searchAnswerOf({
  live,
  caughtUp,
  query,
}: {
  /** The words as typed are a search the API takes. */
  live: boolean;
  /** The debounce is done: the query asks for the words as typed. */
  caughtUp: boolean;
  query: {
    hasData: boolean;
    isPlaceholderData: boolean;
    isError: boolean;
    /**
     * The rows are a cached answer from before this list last asked for the words (an earlier
     * opening, or an earlier ask of the same words): asking again failed, so they are no answer
     * — a person since deleted would be picked. An answer to the current ask keeps standing when
     * a later background read of it fails.
     */
    isKeptFromBefore?: boolean;
  };
}): SearchAnswer {
  if (!live) return 'idle';
  if (!caughtUp || query.isPlaceholderData) return 'waiting';
  if (query.isError && query.isKeptFromBefore) return 'failed';
  if (query.hasData) return 'answered';
  return query.isError ? 'failed' : 'waiting';
}

/**
 * How long ↵ is ignored after the row it was meant for went away: a kept press has just picked
 * (the second of two presses), or the row the user moved to has just left the list. Any other
 * key or press ends it.
 */
const ENTER_GRACE_MS = 400;

const MOVE_KEYS: ReadonlySet<string> = new Set([
  'ArrowDown',
  'ArrowUp',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageDown',
  'PageUp',
]);
/** cmdk's vim bindings: Ctrl N / J next, Ctrl P / K previous. */
const VIM_MOVE_KEYS: ReadonlySet<string> = new Set(['n', 'j', 'p', 'k']);

function isMoveKey(event: KeyboardEvent): boolean {
  return (
    MOVE_KEYS.has(event.key) ||
    (event.ctrlKey && VIM_MOVE_KEYS.has(event.key.toLowerCase()))
  );
}

/**
 * How soon after an IME composition ends its own ↵ comes: Safari ends the composition first and
 * reports the key as one pressed after it.
 */
const COMPOSED_ENTER_MS = 50;

/** The value of the row cmdk's own ↵ would pick now. */
function activeValue(root: HTMLElement): string | null {
  return (
    root.querySelector('[cmdk-item][aria-selected="true"]')?.getAttribute('data-value') ??
    null
  );
}

/** Who moved the highlight: the keys, the pointer, or cmdk itself as rows came and went. */
type Mover = 'keys' | 'pointer' | 'list';

/** The last highlight cmdk reported, with the words and the rows it was chosen among. */
interface ActiveRow {
  value: string;
  by: Mover;
  text: string;
  rows: string;
}

const NO_ACTIVE_ROW: ActiveRow = { value: '', by: 'list', text: '', rows: '' };

/** The same rows, or the same with a next page after them. */
function sameRows(before: string, now: string): boolean {
  return before === now || (before !== '' && now.startsWith(`${before}\n`));
}

/**
 * The highlight cmdk shows: the row the user moved to while it is listed, a hovered or cmdk's own
 * one while the same rows are shown, else the first row.
 */
function highlightOf({
  active,
  text,
  rows,
  rowsKey,
  keepsHover,
  isListed,
}: {
  active: ActiveRow;
  text: string;
  rows: readonly string[];
  rowsKey: string;
  keepsHover: boolean;
  isListed: (value: string) => boolean;
}): string {
  const listed = isListed(active.value) ? active.value : undefined;
  const stays = active.by === 'keys' || (keepsHover && active.by === 'pointer');
  if (active.text === text && (stays || sameRows(active.rows, rowsKey))) {
    if (listed !== undefined) return listed;
  }
  // With no row known here cmdk's own pick stands (⌘K's settings and workspaces).
  return rows[0] ?? listed ?? '';
}

/** A ↵ waiting for its answer. */
interface KeptPress {
  /** The text it was pressed on. */
  text: string;
  /** It was meant for the row the user had moved to: the list was away as they pressed. */
  forMovedRow: boolean;
}

/** What {@link useSearchedList} reads. */
export interface SearchedListArgs {
  /** The search box's text, untrimmed: any change of it drops a kept press. */
  text: string;
  answer: SearchAnswer;
  /** The cmdk values of the rows ↵ can pick, in order. */
  rows: readonly string[];
  /** The first row of the search's own answer — never an add row; none for an empty answer. */
  firstAnswer: string | undefined;
  /**
   * A row that is no answer of the search (⌘K's commands): ↵ runs it at once, and it counts as
   * listed though `rows` may not hold it.
   */
  isLocal?: (value: string) => boolean;
  /** A hovered row stays highlighted when rows arrive around it (⌘K). */
  keepsHover?: boolean;
  /** Pick this row: the answer a kept ↵ waited for is in. */
  onAnswer: (value: string) => void;
}

/** What a cmdk `Command` takes from {@link useSearchedList}. */
export interface SearchedList {
  /** The highlighted row: `Command`'s `value`. */
  highlighted: string;
  /** ↵ picks the highlighted row now — false while it would wait for the answer. */
  picksAtOnce: boolean;
  /** `Command`'s `onValueChange`. */
  onValueChange: (value: string) => void;
  /** Call from `Command`'s `onKeyDown`: takes the ↵ that must not pick yet. */
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  /** Spread on `Command`: what drops a kept press, and what moves the highlight. */
  boxProps: {
    onKeyDownCapture: (event: KeyboardEvent<HTMLElement>) => void;
    onCompositionEndCapture: () => void;
    onPointerMoveCapture: () => void;
    onPointerDownCapture: () => void;
    onClickCapture: () => void;
    onBlurCapture: () => void;
  };
}

/**
 * The keys of a list searched on the server (fix-uploads-search-and-task-answers, bug 17). The
 * rows of the search before stay up while the next answer is on its way, so ↵ there must not pick
 * one of them:
 *
 * - **↵ while the answer waits is kept**, and picks the first row of the answer to exactly those
 *   words, once. An empty or failed answer picks nobody. Any other key, a change of the text, a
 *   press or click, and focus leaving the box drop it.
 * - **A highlight the user moved with the keys is a choice**: ↵ picks that row at once, old or
 *   not. It stays on the same row while that row is listed. When the row goes, the first row is
 *   highlighted, and ↵ picks it only once the answer is in and a moment has passed.
 * - Otherwise the first row is highlighted, and once the answer is in ↵ is cmdk's own.
 *
 * ↵ held down is one press.
 */
export function useSearchedList({
  text,
  answer,
  rows,
  firstAnswer,
  isLocal = () => false,
  keepsHover = false,
  onAnswer,
}: SearchedListArgs): SearchedList {
  const [active, setActive] = useState<ActiveRow>(NO_ACTIVE_ROW);
  const kept = useRef<KeptPress | null>(null);
  /** Who is moving the highlight in the event being handled. */
  const mover = useRef<Mover>('list');
  const graceFrom = useRef(Number.NEGATIVE_INFINITY);
  const composedAt = useRef(Number.NEGATIVE_INFINITY);

  const rowsKey = rows.join('\n');
  const isListed = (value: string) => rows.includes(value) || isLocal(value);
  const movedByKeys = active.text === text && active.by === 'keys';
  const highlighted = highlightOf({ active, text, rows, rowsKey, keepsHover, isListed });

  /** Any other act of the user ends the wait for the last ↵, and the moment after it. */
  const drop = useCallback(() => {
    kept.current = null;
    graceFrom.current = Number.NEGATIVE_INFINITY;
  }, []);
  /**
   * cmdk reports a move inside the event that made it, so the mark lasts for that event only. A
   * task ends it, not a microtask: for a real key press the browser runs the microtasks between
   * this capture handler and cmdk's own, and the mark would be gone before the move is reported.
   */
  const markMover = useCallback((by: Mover) => {
    mover.current = by;
    setTimeout(() => {
      mover.current = 'list';
    }, 0);
  }, []);

  const movedRowGone = movedByKeys && !isListed(active.value);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `rowsKey` IS a trigger — other rows sliding in start the moment again
  useEffect(() => {
    if (movedRowGone) graceFrom.current = performance.now();
  }, [movedRowGone, rowsKey]);

  const pickKept = useEffectEvent((forMovedRow: boolean) => {
    let value = firstAnswer;
    if (forMovedRow) value = isListed(active.value) ? active.value : undefined;
    if (value === undefined) return;
    graceFrom.current = performance.now();
    onAnswer(value);
  });

  useEffect(() => {
    const press = kept.current;
    if (press === null || (press.text === text && answer === 'waiting')) return;
    kept.current = null;
    if (press.text === text && answer === 'answered') pickKept(press.forMovedRow);
  }, [text, answer]);

  /** ↵ that ends an IME composition is part of the typing. */
  const isComposing = (event: KeyboardEvent) =>
    event.nativeEvent.isComposing ||
    performance.now() - composedAt.current < COMPOSED_ENTER_MS;

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Enter' || event.defaultPrevented || isComposing(event)) return;
    const value = activeValue(event.currentTarget);
    const inGrace = performance.now() - graceFrom.current < ENTER_GRACE_MS;
    if (event.repeat || (inGrace && value !== null)) {
      event.preventDefault();
      return;
    }
    if (answer !== 'waiting') return;
    if (value !== null && (isLocal(value) || (movedByKeys && value === active.value))) {
      return;
    }
    event.preventDefault();
    // Nothing typed is no search: the list is still opening, and nobody was asked for.
    if (text.trim() !== '') {
      kept.current = { text, forMovedRow: movedByKeys && rows.length === 0 };
    }
  };

  return {
    highlighted,
    picksAtOnce: answer !== 'waiting' || (movedByKeys && isListed(active.value)),
    onValueChange: (value) => {
      // cmdk reports '' as the rows leave; the row the user moved to may come back.
      if (value !== '') setActive({ value, by: mover.current, text, rows: rowsKey });
    },
    onKeyDown,
    boxProps: {
      onKeyDownCapture: (event) => {
        if (event.key === 'Enter') return;
        drop();
        if (isMoveKey(event)) markMover('keys');
      },
      onCompositionEndCapture: () => {
        composedAt.current = performance.now();
      },
      onPointerMoveCapture: () => markMover('pointer'),
      onPointerDownCapture: drop,
      onClickCapture: drop,
      onBlurCapture: drop,
    },
  };
}
