import { describe, expect, it } from 'vitest';

import {
  closesByGoingBack,
  recordHistoryEntry,
  type SettingsReturnHistory,
  type SettingsReturnLocation,
  trackSettingsReturn,
} from './settings-return.ts';

const at = (
  index: number,
  href: { pathname?: string; search?: string; hash?: string } = {},
): SettingsReturnLocation => ({
  pathname: href.pathname ?? '/organization/acme/patients',
  search: href.search ?? '',
  hash: href.hash ?? '',
  state: { __TSR_index: index },
});

const SETTINGS = { hash: '#settings/account/appearance' };

/** A history standing on `location`; `go` moves it there and tells its listeners. */
function historyAt(location: SettingsReturnLocation) {
  const listeners = new Set<(change: { location: SettingsReturnLocation }) => void>();
  const history = {
    location,
    subscribe: (listener: (change: { location: SettingsReturnLocation }) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    go: (next: SettingsReturnLocation) => {
      history.location = next;
      for (const listener of listeners) listener({ location: next });
    },
  };
  return history satisfies SettingsReturnHistory;
}

describe('settings-return', () => {
  it('goes Back when the entry before is this page without Settings (an in-app opener)', () => {
    const history = historyAt(at(4, SETTINGS));
    recordHistoryEntry(history, at(3));
    expect(closesByGoingBack(history)).toBe(true);
  });

  it('stays when the entry before is another page (a pasted link)', () => {
    const history = historyAt(at(4, SETTINGS));
    recordHistoryEntry(history, at(3, { pathname: '/organization/acme/appointments' }));
    expect(closesByGoingBack(history)).toBe(false);
  });

  it('stays when the page before differs only in its search', () => {
    const history = historyAt(at(4, SETTINGS));
    recordHistoryEntry(history, at(3, { search: '?q=asha' }));
    expect(closesByGoingBack(history)).toBe(false);
  });

  it('stays when Settings was already open on the entry before', () => {
    const history = historyAt(at(4, SETTINGS));
    recordHistoryEntry(history, at(3, SETTINGS));
    expect(closesByGoingBack(history)).toBe(false);
  });

  it('stays on the first entry and on an entry from before a reload', () => {
    expect(closesByGoingBack(historyAt(at(0, SETTINGS)))).toBe(false);
    expect(closesByGoingBack(historyAt(at(7, SETTINGS)))).toBe(false);
  });

  it('reads what an entry shows now, not what it showed before', () => {
    const history = historyAt(at(4, SETTINGS));
    recordHistoryEntry(history, at(3, { pathname: '/organization/acme/appointments' }));
    // Back to 2, then a new page replaces entry 3 and everything after it.
    recordHistoryEntry(history, at(3));
    expect(closesByGoingBack(history)).toBe(true);
  });

  it('keeps one record per history', () => {
    recordHistoryEntry(historyAt(at(4, SETTINGS)), at(3));
    expect(closesByGoingBack(historyAt(at(4, SETTINGS)))).toBe(false);
  });

  describe('trackSettingsReturn', () => {
    it('records the entry shown now and every entry the history moves to', () => {
      const history = historyAt(at(3));
      trackSettingsReturn(history);
      // An in-app opener pushes Settings over this page.
      history.go(at(4, SETTINGS));
      expect(closesByGoingBack(history)).toBe(true);
      // Back, then another page, then Settings over it from a link elsewhere.
      history.go(at(3, { pathname: '/organization/acme/appointments' }));
      history.go(at(4, SETTINGS));
      expect(closesByGoingBack(history)).toBe(false);
    });

    it('subscribes once per history, however often it is asked', () => {
      const history = historyAt(at(3));
      let subscriptions = 0;
      const counted = {
        ...history,
        get location() {
          return history.location;
        },
        subscribe: (listener: (change: { location: SettingsReturnLocation }) => void) => {
          subscriptions += 1;
          return history.subscribe(listener);
        },
      };
      trackSettingsReturn(counted);
      trackSettingsReturn(counted);
      expect(subscriptions).toBe(1);
    });
  });
});
