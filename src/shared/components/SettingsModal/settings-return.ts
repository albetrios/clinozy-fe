import { isSettingsHash } from './settings-hash-grammar.ts';

/**
 * Where closing Settings may go Back to. An in-app opener pushes
 * `#settings/…` onto the page it is on, so the entry before it is that page and
 * Back closes Settings where the person was. A pasted link or a bookmark opens
 * Settings with some other entry before it — another page, another clinic's page
 * — and Back there left the page Settings was opened on. So Back is taken only
 * when this tab saw the entry before the current one hold this same page
 * (path + search) without Settings; otherwise closing clears the hash in place.
 *
 * The record is kept per history (one per tab, gone on reload — an entry from
 * before a reload is unknown, so closing stays on the page) and by TanStack's
 * `__TSR_index`, which counts the entries of a tab. It lives in the Settings
 * chunk, off the first paint: the root's Settings warm-up starts it
 * ({@link trackSettingsReturn}) as soon as that chunk is in — while the startup
 * splash still holds the page, so the entries that matter are all seen.
 */

/** The part of a history location this needs (TanStack's `HistoryLocation`). */
export interface SettingsReturnLocation {
  pathname: string;
  search: string;
  hash: string;
  state: { __TSR_index?: number };
}

/** The part of a router history this needs (TanStack's `RouterHistory`). */
export interface SettingsReturnHistory {
  location: SettingsReturnLocation;
  subscribe: (
    listener: (change: { location: SettingsReturnLocation }) => void,
  ) => unknown;
}

interface RecordedEntry {
  page: string;
  settings: boolean;
}

const entriesByHistory = new WeakMap<object, Map<number, RecordedEntry>>();
const trackedHistories = new WeakSet<object>();

const pageOf = (location: SettingsReturnLocation) =>
  `${location.pathname}${location.search}`;

/** Remember what one history entry shows. */
export function recordHistoryEntry(
  history: object,
  location: SettingsReturnLocation,
): void {
  const index = location.state.__TSR_index;
  if (index === undefined) return;
  let entries = entriesByHistory.get(history);
  if (!entries) {
    entries = new Map();
    entriesByHistory.set(history, entries);
  }
  entries.set(index, { page: pageOf(location), settings: isSettingsHash(location.hash) });
}

/**
 * Record the entry this history shows now, then every entry it moves to. Once per history;
 * a later call (another warm-up, the modal's own mount) changes nothing.
 */
export function trackSettingsReturn(history: SettingsReturnHistory): void {
  if (trackedHistories.has(history)) return;
  trackedHistories.add(history);
  recordHistoryEntry(history, history.location);
  history.subscribe(({ location }) => recordHistoryEntry(history, location));
}

/** True when Back from the current entry lands on this same page with Settings closed. */
export function closesByGoingBack(history: SettingsReturnHistory): boolean {
  const { location } = history;
  const index = location.state.__TSR_index;
  if (index === undefined || index < 1) return false;
  const previous = entriesByHistory.get(history)?.get(index - 1);
  return (
    previous !== undefined && !previous.settings && previous.page === pageOf(location)
  );
}
