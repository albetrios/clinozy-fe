import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as localeApplication from '@/lib/i18n/apply-document-locale.ts';
import { deviceIsIn } from '@/tests/utils/device-time-zone.ts';

import { useLocaleStore } from './useLocaleStore.ts';

const KEY = 'locale-preference';

const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null').state;

/** Another tab saves `change` over the stored copy; `told`: this tab hears of it. */
function otherTabSaves(change: Record<string, unknown>, told: boolean, version = 8) {
  localStorage.setItem(
    KEY,
    JSON.stringify({ state: { ...stored(), ...change }, version }),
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

  describe('beside a tab of version 7, on a device in India', () => {
    /** The older tab writes its whole old copy — the American start — over the entry. */
    const oldTabSaves = (told: boolean, change: Record<string, unknown> = {}) =>
      otherTabSaves({ formatLocale: 'en-US', currencyCode: 'USD', ...change }, told, 7);

    beforeEach(() => deviceIsIn('Asia/Kolkata'));

    it('keeps India when the old tab saves the American start again', async () => {
      oldTabSaves(true, { numberStyle: 'compact' });
      expect(useLocaleStore.getState()).toMatchObject({
        formatLocale: 'en-IN',
        currencyCode: 'INR',
        numberStyle: 'compact',
      });
      await useLocaleStore.persist.rehydrate();
      expect(stored()).toMatchObject({ formatLocale: 'en-IN', currencyCode: 'INR' });
    });

    it('keeps the United States somebody picked, live and after a reload', async () => {
      useLocaleStore.getState().setFormatLocale('en-US');
      await useLocaleStore.persist.rehydrate();
      expect(useLocaleStore.getState().formatLocale).toBe('en-US');
      oldTabSaves(true);
      expect(useLocaleStore.getState().formatLocale).toBe('en-US');
      oldTabSaves(false);
      await useLocaleStore.persist.rehydrate();
      expect(useLocaleStore.getState()).toMatchObject({
        formatLocale: 'en-US',
        currencyCode: 'USD',
      });
    });

    it('reads a date format only the old tab offers', () => {
      oldTabSaves(true, { dateFormat: 'datetime' });
      expect(useLocaleStore.getState().dateFormat).toBe('date');
      otherTabSaves({ dateFormat: 'full' }, true);
      expect(useLocaleStore.getState().dateFormat).toBe('long');
    });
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
