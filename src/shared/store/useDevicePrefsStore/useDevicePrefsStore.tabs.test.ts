import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PRODUCT_NAMESPACE } from '@/lib/product-identity.ts';

const KEY = `${PRODUCT_NAMESPACE}-clinic-device-prefs`;
const PATIENTS = 'usr_first:patients';

const view = (id: string) => ({ id, name: id, filters: { status: [id] } });

/** Load the store afresh over the same storage: a second tab, or this one reloaded. */
async function openTab() {
  vi.resetModules();
  const { useDevicePrefsStore } = await import('./useDevicePrefsStore.ts');
  return useDevicePrefsStore;
}

/** What the browser tells the other tabs after a write. */
const tellOtherTabs = () =>
  window.dispatchEvent(new StorageEvent('storage', { key: KEY }));

const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null');

const viewIds = (tab: Awaited<ReturnType<typeof openTab>>, key = PATIENTS) =>
  (tab.getState().savedViews[key] ?? []).map((saved) => saved.id);

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('useDevicePrefsStore in several tabs', () => {
  it('23-a keeps the first tab’s view when a tab never told of it changes a column', async () => {
    const first = await openTab();
    const second = await openTab();
    first.getState().saveView(PATIENTS, view('vip'));
    second.getState().setHiddenColumns('patients', ['email']);

    const reloaded = await openTab();
    expect(viewIds(reloaded)).toEqual(['vip']);
    expect(reloaded.getState().hiddenColumns).toEqual({ patients: ['email'] });
  });

  it('23-b keeps each person’s views when another person signs in in an old tab', async () => {
    const first = await openTab();
    const second = await openTab();
    first.getState().saveView(PATIENTS, view('vip'));
    second.getState().saveView('usr_second:patients', view('new'));

    const reloaded = await openTab();
    expect(viewIds(reloaded)).toEqual(['vip']);
    expect(viewIds(reloaded, 'usr_second:patients')).toEqual(['new']);
  });

  it('23-c keeps every choice in memory when the storage is full', async () => {
    const tab = await openTab();
    tab.getState().setPhotoSize('small');
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(() => tab.getState().setPhotoSize('large')).not.toThrow();
    expect(() => tab.getState().setLeadChatWidth(500)).not.toThrow();
    expect(tab.getState()).toMatchObject({ photoSize: 'large', leadChatWidth: 500 });

    full.mockRestore();
    tab.getState().setHiddenColumns('patients', ['age']);
    expect(stored().state).toMatchObject({ photoSize: 'large', leadChatWidth: 500 });
  });

  it('23-c works from memory when the storage is blocked', async () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const tab = await openTab();
    expect(() => tab.getState().saveView(PATIENTS, view('vip'))).not.toThrow();
    expect(tellOtherTabs).not.toThrow();
    tab.getState().setPhotoSize('large');
    expect(viewIds(tab)).toEqual(['vip']);
  });

  it.each([
    '{broken',
    '7',
    '{"state":null,"version":2}',
    '{"state":{"savedViews":null}}',
    `{"state":{"savedViews":{"${PATIENTS}":5},"hiddenColumns":{"patients":5}},"version":2}`,
  ])('23-c survives a corrupt entry: %s', async (corrupt) => {
    const tab = await openTab();
    tab.getState().setPhotoSize('large');
    localStorage.setItem(KEY, corrupt);
    tellOtherTabs();
    tab.getState().saveView(PATIENTS, view('vip'));
    expect(tab.getState().photoSize).toBe('large');
    expect(viewIds(await openTab())).toEqual(['vip']);

    localStorage.setItem(KEY, corrupt);
    const opened = await openTab();
    expect(() => opened.getState().saveView(PATIENTS, view('new'))).not.toThrow();
  });

  it('23-c drops version 1 views a tab of an older build writes, and does not answer it', async () => {
    const tab = await openTab();
    const older = JSON.stringify({
      version: 1,
      state: { photoSize: 'large', savedViews: { patients: [view('old')] } },
    });
    localStorage.setItem(KEY, older);
    tellOtherTabs();
    expect(tab.getState()).toMatchObject({ photoSize: 'large', savedViews: {} });
    expect(localStorage.getItem(KEY)).toBe(older);
  });

  it('23-c keeps a newer build’s version and fields', async () => {
    const tab = await openTab();
    const newer = JSON.stringify({
      state: { photoSize: 'large', somethingNew: { kept: true } },
      version: 3,
    });
    localStorage.setItem(KEY, newer);
    tellOtherTabs();
    const opened = await openTab();
    // Reading alone writes nothing: two builds never answer each other for ever.
    expect(localStorage.getItem(KEY)).toBe(newer);
    expect(opened.getState().photoSize).toBe('large');

    tab.getState().setLeadChatWidth(500);
    expect(stored()).toMatchObject({
      version: 3,
      state: { photoSize: 'large', leadChatWidth: 500, somethingNew: { kept: true } },
    });
  });

  it('keeps both views when each tab saves one', async () => {
    const first = await openTab();
    const second = await openTab();
    first.getState().saveView(PATIENTS, view('vip'));
    second.getState().saveView(PATIENTS, view('new'));
    expect(viewIds(await openTab())).toEqual(['vip', 'new']);
  });

  it('removes only the view removed in one tab', async () => {
    const first = await openTab();
    first.getState().saveView(PATIENTS, view('vip'));
    const second = await openTab();
    first.getState().saveView(PATIENTS, view('new'));
    second.getState().removeView(PATIENTS, 'vip');
    expect(viewIds(await openTab())).toEqual(['new']);
  });

  it('keeps the photo size of one tab and the chat width of the other', async () => {
    const first = await openTab();
    const second = await openTab();
    first.getState().setPhotoSize('large');
    second.getState().setLeadChatWidth(500);
    const reloaded = await openTab();
    expect(reloaded.getState()).toMatchObject({ photoSize: 'large', leadChatWidth: 500 });
  });

  it('keeps hidden columns over a reload', async () => {
    (await openTab()).getState().setHiddenColumns('patients', ['email', 'age']);
    const reloaded = await openTab();
    expect(reloaded.getState().hiddenColumns.patients).toEqual(['email', 'age']);
  });

  it('takes another tab’s change live, without writing it back', async () => {
    const first = await openTab();
    const second = await openTab();
    first.getState().saveView(PATIENTS, view('vip'));
    const write = vi.spyOn(Storage.prototype, 'setItem');
    tellOtherTabs();
    expect(viewIds(second)).toEqual(['vip']);
    expect(write).not.toHaveBeenCalled();
    // The same choice again changes nothing, so no other tab is woken.
    second.getState().setPhotoSize(second.getState().photoSize);
    expect(write).not.toHaveBeenCalled();
  });

  it('keeps its choices when another tab removes the entry, and saves them again', async () => {
    const tab = await openTab();
    tab.getState().saveView(PATIENTS, view('vip'));
    localStorage.removeItem(KEY);
    tellOtherTabs();
    expect(viewIds(tab)).toEqual(['vip']);
    tab.getState().setPhotoSize('large');
    expect(viewIds(await openTab())).toEqual(['vip']);
  });
});
