import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as localeApplication from '@/lib/i18n/apply-document-locale.ts';

import { useLocaleStore } from './useLocaleStore.ts';

const KEY = 'locale-preference';

const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null').state;

/** Another tab saves `change` over the stored copy; `told`: this tab hears of it. */
function otherTabSaves(change: Record<string, unknown>, told: boolean) {
  localStorage.setItem(
    KEY,
    JSON.stringify({ state: { ...stored(), ...change }, version: 7 }),
  );
  if (told) window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
}

beforeEach(async () => {
  await vi.waitFor(() => expect(useLocaleStore.getState().isLocaleReady).toBe(true));
  await useLocaleStore.getState().setLocale('en');
  useLocaleStore.getState().setDateFormat('auto');
  useLocaleStore.getState().setNumberStyle('auto');
  useLocaleStore.getState().setTextDirection('auto');
});

afterEach(() => vi.restoreAllMocks());

describe('useLocaleStore in several tabs', () => {
  it('does not put back an old date format when an old tab changes the number style', () => {
    otherTabSaves({ dateFormat: 'iso' }, false);
    useLocaleStore.getState().setNumberStyle('compact');
    expect(stored()).toMatchObject({ dateFormat: 'iso', numberStyle: 'compact' });
    expect(useLocaleStore.getState().dateFormat).toBe('iso');
  });

  it('does not put back an old language, and switches to the new one', async () => {
    otherTabSaves({ locale: 'fr', formatLocale: 'fr-FR' }, false);
    useLocaleStore.getState().setNumberStyle('compact');
    expect(stored()).toMatchObject({ locale: 'fr', numberStyle: 'compact' });
    await vi.waitFor(() => expect(useLocaleStore.getState().locale).toBe('fr'));
    expect(document.documentElement.lang).toBe('fr');
    expect(stored()).toMatchObject({ locale: 'fr', formatLocale: 'fr-FR' });
  });

  it('takes another tab’s language and direction live, without writing back', async () => {
    otherTabSaves({ locale: 'ar' }, true);
    const write = vi.spyOn(Storage.prototype, 'setItem');
    await vi.waitFor(() => expect(useLocaleStore.getState().locale).toBe('ar'));
    expect(document.documentElement.dir).toBe('rtl');
    otherTabSaves({ textDirection: 'ltr' }, true);
    await vi.waitFor(() => expect(document.documentElement.dir).toBe('ltr'));
    // The one write is the other tab's.
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('lets this tab’s own choice win over a language it was never told of', async () => {
    otherTabSaves({ locale: 'fr' }, false);
    await useLocaleStore.getState().setLocale('de');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(useLocaleStore.getState().locale).toBe('de');
    expect(document.documentElement.lang).toBe('de');
    expect(stored().locale).toBe('de');
  });

  it('follows the last language when the other tab changes its mind meanwhile', async () => {
    otherTabSaves({ locale: 'fr' }, true);
    await Promise.resolve();
    otherTabSaves({ locale: 'en' }, true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(useLocaleStore.getState().locale).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(stored().locale).toBe('en');
  });

  it('keeps the saved language when its copy does not load', async () => {
    vi.spyOn(localeApplication, 'applyDocumentLocale').mockRejectedValue(
      new Error('chunk failed'),
    );
    otherTabSaves({ locale: 'fr' }, true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    useLocaleStore.getState().setNumberStyle('compact');
    expect(useLocaleStore.getState().locale).toBe('en');
    expect(stored()).toMatchObject({ locale: 'fr', numberStyle: 'compact' });
  });

  it('keeps the saved language when startup falls back to English', async () => {
    useLocaleStore.setState({ locale: 'fr', isLocaleReady: false });
    await useLocaleStore.getState().recoverInitialLocale();
    expect(useLocaleStore.getState().locale).toBe('en');
    expect(stored().locale).toBe('fr');
  });
});
