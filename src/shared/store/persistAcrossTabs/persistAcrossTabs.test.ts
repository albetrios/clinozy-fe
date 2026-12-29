import { afterEach, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';

import { persistAcrossTabs } from './index.ts';

const KEY = 'test-shared-choices';

interface Choices {
  color: string;
  size: number;
  setColor: (color: string) => void;
}

/** One tab's store over the shared entry. */
const openTab = (onTaken?: (previous: Choices) => void) =>
  create<Choices>()(
    persistAcrossTabs(
      (set) => ({ color: 'red', size: 1, setColor: (color) => set({ color }) }),
      { name: KEY, version: 1 },
      { onTaken },
    ),
  );
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null') as unknown;
/** Tell this window of another tab's write, as the browser does. */
const tell = (key: string) => window.dispatchEvent(new StorageEvent('storage', { key }));

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('persistAcrossTabs', () => {
  it('takes what another tab saved before it writes, untold', () => {
    const first = openTab();
    const second = openTab();
    first.setState({ size: 5 });
    second.getState().setColor('blue');
    expect(second.getState()).toMatchObject({ color: 'blue', size: 5 });
    expect(stored()).toMatchObject({ state: { color: 'blue', size: 5 } });
  });

  it('takes a change it is told of at once, without writing it again', () => {
    const first = openTab();
    const taken = vi.fn();
    const second = openTab(taken);
    first.getState().setColor('green');
    const write = vi.spyOn(Storage.prototype, 'setItem');
    tell('another-entry');
    expect(second.getState().color).toBe('red');
    tell(KEY);
    expect(second.getState().color).toBe('green');
    expect(taken).toHaveBeenCalledWith(expect.objectContaining({ color: 'red' }));
    expect(write).not.toHaveBeenCalled();
  });

  it('keeps the choice in memory while storage refuses it, and writes it later', () => {
    const tab = openTab();
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(() => tab.getState().setColor('blue')).not.toThrow();
    expect(tab.getState().color).toBe('blue');
    full.mockRestore();
    tab.setState({ size: 3 });
    expect(stored()).toMatchObject({ state: { color: 'blue', size: 3 } });
  });

  it('leaves the version and the unknown fields of a newer build alone', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ state: { color: 'red', size: 1, shade: 'dark' }, version: 9 }),
    );
    openTab().getState().setColor('blue');
    expect(stored()).toMatchObject({
      state: { color: 'blue', shade: 'dark' },
      version: 9,
    });
  });
});
