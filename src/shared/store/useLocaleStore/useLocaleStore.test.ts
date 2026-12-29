import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as localeApplication from '@/lib/i18n/apply-document-locale.ts';
import { applyDocumentLocale } from '@/lib/i18n/apply-document-locale.ts';
import i18n from '@/lib/i18n/i18n.ts';
import * as i18nResources from '@/lib/i18n/i18n-resources.ts';
import * as namespaceLoader from '@/lib/i18n/load-namespace.ts';
import { ensureNamespace } from '@/lib/i18n/load-namespace.ts';
import { I18N_NAMESPACES } from '@/lib/i18n/namespaces.ts';
import { deviceIsIn } from '@/tests/utils/device-time-zone.ts';

import { localeFormatPrefs, useLocaleStore } from './useLocaleStore.ts';

describe('useLocaleStore', () => {
  beforeEach(async () => {
    useLocaleStore.setState({
      locale: 'en',
      dateFormat: 'auto',
      textDirection: 'auto',
    });
    await applyDocumentLocale('en', 'auto');
  });

  it('persists and applies a new locale', async () => {
    await ensureNamespace('en', I18N_NAMESPACES.auth);
    await useLocaleStore.getState().setLocale('zh');
    expect(useLocaleStore.getState().locale).toBe('zh');
    expect(i18n.language).toBe('zh');
    expect(document.documentElement.lang).toBe('zh');
    expect(i18n.t('mfa.heading', { ns: I18N_NAMESPACES.auth })).toBe('双因素认证');
  });

  it('switching to Arabic flips the document direction to RTL', async () => {
    await useLocaleStore.getState().setLocale('ar');
    expect(document.documentElement.dir).toBe('rtl');
    await useLocaleStore.getState().setLocale('en');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('text direction preference overrides language without changing locale', () => {
    useLocaleStore.getState().setTextDirection('rtl');
    expect(useLocaleStore.getState().textDirection).toBe('rtl');
    expect(useLocaleStore.getState().locale).toBe('en');
    expect(document.documentElement.dir).toBe('rtl');
    useLocaleStore.getState().setTextDirection('ltr');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('forced LTR keeps Arabic UI from flipping the document', async () => {
    useLocaleStore.getState().setTextDirection('ltr');
    await useLocaleStore.getState().setLocale('ar');
    expect(useLocaleStore.getState().locale).toBe('ar');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('language carries a regional currency (full locale experience)', async () => {
    await useLocaleStore.getState().setLocale('hi');
    expect(useLocaleStore.getState().formatLocale).toBe('hi-IN');
    expect(useLocaleStore.getState().currencyCode).toBe('INR');
  });

  it('English carries India: day first, Indian grouping, rupees', async () => {
    await useLocaleStore.getState().setLocale('fr');
    await useLocaleStore.getState().setLocale('en');
    expect(useLocaleStore.getState()).toMatchObject({
      formatLocale: 'en-IN',
      currencyCode: 'INR',
    });
  });

  it('changing the region snaps the currency to that region', () => {
    useLocaleStore.getState().setFormatLocale('ja-JP');
    expect(useLocaleStore.getState().currencyCode).toBe('JPY');
    useLocaleStore.getState().setFormatLocale('de-DE');
    expect(useLocaleStore.getState().currencyCode).toBe('EUR');
  });

  it('stores date format preference independently', () => {
    useLocaleStore.getState().setDateFormat('date');
    expect(useLocaleStore.getState().dateFormat).toBe('date');
  });

  it('stores expanded regional preferences', () => {
    useLocaleStore.getState().setHourCycle('h23');
    useLocaleStore.getState().setNumberStyle('compact');
    useLocaleStore.getState().setCurrencyDisplay('code');
    expect(useLocaleStore.getState().hourCycle).toBe('h23');
    expect(useLocaleStore.getState().numberStyle).toBe('compact');
    expect(useLocaleStore.getState().currencyDisplay).toBe('code');
  });

  it('stores timezone preference independently of region changes', () => {
    useLocaleStore.getState().setTimeZone('UTC');
    expect(useLocaleStore.getState().timeZone).toBe('UTC');
    useLocaleStore.getState().setFormatLocale('ja-JP');
    expect(useLocaleStore.getState().timeZone).toBe('UTC');
    useLocaleStore.getState().setFormatLocale('en-IN');
    expect(useLocaleStore.getState().timeZone).toBe('UTC');
  });

  it('keeps the clinic timezone (auto) when the region changes', () => {
    useLocaleStore.setState({ timeZone: 'auto' });
    useLocaleStore.getState().setFormatLocale('ja-JP');
    expect(useLocaleStore.getState().timeZone).toBe('auto');
  });

  it('does not clobber an explicit timezone when the UI language changes', async () => {
    useLocaleStore.getState().setTimeZone('UTC');
    await useLocaleStore.getState().setLocale('ja');
    expect(useLocaleStore.getState().locale).toBe('ja');
    expect(useLocaleStore.getState().formatLocale).toBe('ja-JP');
    expect(useLocaleStore.getState().timeZone).toBe('UTC');
  });

  it('keeps the clinic timezone (auto) when the UI language changes', async () => {
    useLocaleStore.setState({ timeZone: 'auto' });
    await useLocaleStore.getState().setLocale('hi');
    expect(useLocaleStore.getState().timeZone).toBe('auto');
  });

  it('stores a currency code override independently', () => {
    useLocaleStore.getState().setCurrencyCode('EUR');
    expect(useLocaleStore.getState().currencyCode).toBe('EUR');
  });
});

describe('useLocaleStore — persistence contract', () => {
  it('migrate falls back to full defaults for non-object persisted state', () => {
    const migrate = useLocaleStore.persist.getOptions().migrate;
    const migrated = migrate?.(null, 3) as Record<string, unknown>;

    expect(migrated.locale).toBe('en');
    expect(migrated.dateFormat).toBe('auto');
    expect(migrated.timeZone).toBe('auto');
    expect(migrated.textDirection).toBe('auto');
  });

  it('migrate normalizes every corrupted field to a safe value', () => {
    const migrate = useLocaleStore.persist.getOptions().migrate;
    const migrated = migrate?.(
      {
        locale: 'klingon',
        formatLocale: 'not-a-tag',
        dateFormat: 'weird',
        hourCycle: '13h',
        timeZone: 42,
        textDirection: 'sideways',
        numberStyle: 'roman',
        currencyDisplay: 'seashells',
        currencyCode: 'not-a-code',
      },
      6,
    ) as Record<string, unknown>;

    expect(migrated.locale).toBe('en');
    expect(typeof migrated.formatLocale).toBe('string');
    expect(migrated.dateFormat).toBe('auto');
    expect(migrated.hourCycle).toBe('auto');
    expect(migrated.timeZone).toBe('auto');
    expect(migrated.textDirection).toBe('auto');
    expect(migrated.numberStyle).toBe('auto');
    expect(migrated.currencyDisplay).toBe('auto');
    expect(typeof migrated.currencyCode).toBe('string');
    expect(migrated.currencyCode).not.toBe('not-a-code');
  });

  it('migrate preserves a valid persisted preference set', () => {
    const migrate = useLocaleStore.persist.getOptions().migrate;
    const migrated = migrate?.(
      {
        locale: 'ar',
        dateFormat: 'iso',
        textDirection: 'ltr',
        timeZone: 'Asia/Kolkata',
      },
      6,
    ) as Record<string, unknown>;

    expect(migrated.locale).toBe('ar');
    expect(migrated.dateFormat).toBe('iso');
    expect(migrated.textDirection).toBe('ltr');
    expect(migrated.timeZone).toBe('Asia/Kolkata');
  });

  describe('the American start of version 7', () => {
    const formerStart = {
      locale: 'en',
      formatLocale: 'en-US',
      currencyCode: 'USD',
      timeZone: 'auto',
    };
    const moved = (saved: Record<string, unknown>, version = 7) =>
      useLocaleStore.persist.getOptions().migrate?.(saved, version);

    beforeEach(() => localStorage.clear());
    afterEach(() => vi.restoreAllMocks());

    it.each(['Asia/Kolkata', 'Asia/Calcutta'])(
      'becomes India on a device in %s',
      (zone) => {
        deviceIsIn(zone);
        expect(moved(formerStart)).toMatchObject({
          formatLocale: 'en-IN',
          currencyCode: 'INR',
        });
      },
    );

    it('becomes India where the saved time zone is Indian', () => {
      deviceIsIn('UTC');
      expect(moved({ ...formerStart, timeZone: 'Asia/Kolkata' })).toMatchObject({
        formatLocale: 'en-IN',
        timeZone: 'Asia/Kolkata',
      });
    });

    it('stays American anywhere else', () => {
      deviceIsIn('America/New_York');
      expect(moved(formerStart)).toMatchObject(formerStart);
    });

    it('leaves another region, another language and a picked currency alone', () => {
      deviceIsIn('Asia/Kolkata');
      const british = { ...formerStart, formatLocale: 'en-GB', currencyCode: 'GBP' };
      expect(moved(british)).toMatchObject(british);
      const german = { ...formerStart, locale: 'de' };
      expect(moved(german)).toMatchObject(german);
      expect(moved({ ...formerStart, currencyCode: 'EUR' })).toMatchObject({
        formatLocale: 'en-IN',
        currencyCode: 'EUR',
      });
    });

    it('never moves the United States saved by this version', () => {
      deviceIsIn('Asia/Kolkata');
      expect(moved(formerStart, 8)).toMatchObject(formerStart);
    });
  });

  it('reads a saved date format that is no longer offered as the nearest one', () => {
    const { migrate, merge } = useLocaleStore.persist.getOptions();
    expect(migrate?.({ dateFormat: 'full' }, 7)).toMatchObject({ dateFormat: 'long' });
    // Also in an entry of this version, where an older tab may still save one.
    expect(merge?.({ dateFormat: 'time' }, useLocaleStore.getState()).dateFormat).toBe(
      'auto',
    );
  });

  it('rehydration re-applies the persisted locale to the document', async () => {
    const onRehydrate = useLocaleStore.persist.getOptions().onRehydrateStorage;
    const apply = onRehydrate?.(useLocaleStore.getState());

    apply?.({ ...useLocaleStore.getState(), locale: 'ar', textDirection: 'auto' });

    await vi.waitFor(() => {
      expect(document.documentElement.lang).toBe('ar');
      expect(document.documentElement.dir).toBe('rtl');
    });

    // Restore for neighbouring suites.
    await applyDocumentLocale('en', 'auto');
  });

  it('localeFormatPrefs projects exactly the Intl-relevant fields', () => {
    const prefs = localeFormatPrefs({
      locale: 'en',
      formatLocale: 'en-GB',
      dateFormat: 'iso',
      hourCycle: 'h23',
      timeZone: 'UTC',
      numberStyle: 'auto',
      currencyDisplay: 'symbol',
      currencyCode: 'GBP',
    });

    expect(prefs).toEqual({
      locale: 'en',
      formatLocale: 'en-GB',
      dateFormat: 'iso',
      hourCycle: 'h23',
      timeZone: 'UTC',
      numberStyle: 'auto',
      currencyDisplay: 'symbol',
      currencyCode: 'GBP',
    });
  });

  it('reads instants in the clinic’s zone until the member picks one', () => {
    const state = useLocaleStore.getState();
    expect(localeFormatPrefs({ ...state, timeZone: 'auto' }).timeZone).toBe(
      'Asia/Kolkata',
    );
    expect(localeFormatPrefs({ ...state, timeZone: 'Asia/Tokyo' }).timeZone).toBe(
      'Asia/Tokyo',
    );
  });
});

function deferredLocale() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

describe('initial locale readiness', () => {
  beforeEach(async () => {
    await vi.waitFor(() => expect(useLocaleStore.getState().isLocaleReady).toBe(true));
    await i18n.changeLanguage('en');
    useLocaleStore.setState({
      locale: 'ar',
      isLocaleReady: false,
      savedLocale: null,
      formatLocale: 'ja-JP',
      currencyCode: 'JPY',
      timeZone: 'Asia/Kolkata',
      dateFormat: 'iso',
      textDirection: 'ltr',
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await useLocaleStore.getState().recoverInitialLocale();
  });

  function hydrate() {
    const finish = useLocaleStore.persist
      .getOptions()
      .onRehydrateStorage?.(useLocaleStore.getState());
    finish?.(useLocaleStore.getState());
  }

  it('does not mark synchronous storage hydration as translation readiness', async () => {
    const pending = deferredLocale();
    vi.spyOn(localeApplication, 'applyDocumentLocale').mockReturnValue(pending.promise);
    hydrate();
    await Promise.resolve();
    expect(useLocaleStore.persist.hasHydrated()).toBe(true);
    expect(useLocaleStore.getState().isLocaleReady).toBe(false);
    pending.resolve();
    await vi.waitFor(() => expect(useLocaleStore.getState().isLocaleReady).toBe(true));
    expect(useLocaleStore.getState()).toMatchObject({
      locale: 'ar',
      formatLocale: 'ja-JP',
      currencyCode: 'JPY',
      timeZone: 'Asia/Kolkata',
    });
  });

  it('starts in English when the copy fails, and keeps every preference', async () => {
    vi.spyOn(localeApplication, 'applyDocumentLocale').mockRejectedValue(
      new Error('chunk failed'),
    );
    hydrate();
    await vi.waitFor(() => expect(useLocaleStore.getState().isLocaleReady).toBe(true));
    expect(useLocaleStore.getState()).toMatchObject({
      locale: 'en',
      savedLocale: 'ar',
      formatLocale: 'ja-JP',
      currencyCode: 'JPY',
      timeZone: 'Asia/Kolkata',
      dateFormat: 'iso',
      textDirection: 'ltr',
    });
    expect(i18n.language).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('recovers storage failure before any locale application', async () => {
    const apply = vi.spyOn(localeApplication, 'applyDocumentLocale');
    // Nothing was read, so the store still holds its default language.
    useLocaleStore.setState({ locale: 'en' });
    const finish = useLocaleStore.persist
      .getOptions()
      .onRehydrateStorage?.(useLocaleStore.getState());
    finish?.(undefined, new Error('storage unavailable'));
    await vi.waitFor(() => expect(useLocaleStore.getState().isLocaleReady).toBe(true));
    expect(apply).not.toHaveBeenCalled();
    expect(useLocaleStore.getState().locale).toBe('en');
  });

  it('shows English at the deadline, then the chosen language once its copy arrives (bug 85)', async () => {
    const pending = deferredLocale();
    const original = localeApplication.applyDocumentLocale;
    const apply = vi
      .spyOn(localeApplication, 'applyDocumentLocale')
      .mockImplementation(async (...args) => {
        await pending.promise;
        await original(...args);
      });
    hydrate();
    await Promise.resolve();
    await useLocaleStore.getState().recoverInitialLocale();
    expect(useLocaleStore.getState()).toMatchObject({
      locale: 'en',
      savedLocale: 'ar',
      isLocaleReady: true,
    });
    expect(i18n.language).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    // What is saved is still the choice, so the next start is in it whatever happens now.
    const saved = localStorage.getItem('locale-preference') ?? '';
    expect(JSON.parse(saved)).toMatchObject({ state: { locale: 'ar' } });

    pending.resolve();
    await vi.waitFor(() => expect(i18n.language).toBe('ar'));
    expect(document.documentElement.lang).toBe('ar');
    await vi.waitFor(() =>
      expect(useLocaleStore.getState()).toMatchObject({
        locale: 'ar',
        savedLocale: null,
      }),
    );
    expect(apply).toHaveBeenCalledTimes(2);
  });

  it('opens a room in English while the chosen language is late, then changes it with the rest', async () => {
    const late = deferredLocale();
    const load = i18nResources.loadLocaleNamespace;
    vi.spyOn(i18nResources, 'loadLocaleNamespace').mockImplementation(
      async (locale, ns) => {
        if (locale === 'ko') await late.promise;
        return load(locale, ns);
      },
    );
    useLocaleStore.setState({ locale: 'ko', textDirection: 'auto' });
    await useLocaleStore.getState().recoverInitialLocale();
    expect(useLocaleStore.getState().locale).toBe('en');

    // What a lazy route asks for: resolves without the late language.
    await ensureNamespace(useLocaleStore.getState().locale, I18N_NAMESPACES.today);
    expect(i18n.language).toBe('en');
    expect(i18n.hasResourceBundle('en', I18N_NAMESPACES.today)).toBe(true);

    late.resolve();
    await vi.waitFor(() => expect(i18n.language).toBe('ko'));
    expect(i18n.hasResourceBundle('ko', I18N_NAMESPACES.today)).toBe(true);
    await vi.waitFor(() => expect(useLocaleStore.getState().locale).toBe('ko'));
  });

  it('opens a room in English when the chosen language does not load at all', async () => {
    const load = i18nResources.loadLocaleNamespace;
    vi.spyOn(i18nResources, 'loadLocaleNamespace').mockImplementation(
      async (locale, ns) => {
        if (locale === 'it') throw new Error('chunk failed');
        return load(locale, ns);
      },
    );
    useLocaleStore.setState({ locale: 'it' });
    hydrate();
    await vi.waitFor(() => expect(useLocaleStore.getState().isLocaleReady).toBe(true));
    await expect(
      ensureNamespace(useLocaleStore.getState().locale, I18N_NAMESPACES.payments),
    ).resolves.toBeUndefined();
    // Picked again by hand, it fails again: rooms still open.
    await expect(useLocaleStore.getState().setLocale('it')).rejects.toThrow();
    await expect(
      ensureNamespace(useLocaleStore.getState().locale, I18N_NAMESPACES.tasks),
    ).resolves.toBeUndefined();
    expect(i18n.language).toBe('en');
    expect(useLocaleStore.getState()).toMatchObject({ locale: 'en', savedLocale: 'it' });
  });

  it('gives a language picked during the start in English the last word', async () => {
    const late = deferredLocale();
    const original = localeApplication.applyDocumentLocale;
    vi.spyOn(localeApplication, 'applyDocumentLocale').mockImplementation(
      async (...args) => {
        if (args[0] === 'ar') await late.promise;
        await original(...args);
      },
    );
    await useLocaleStore.getState().recoverInitialLocale();
    await useLocaleStore.getState().setLocale('fr');
    late.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(useLocaleStore.getState().locale).toBe('fr');
    expect(i18n.language).toBe('fr');
  });

  it('follows the language on screen when the direction changes meanwhile', async () => {
    vi.spyOn(localeApplication, 'applyDocumentLocale').mockRejectedValue(
      new Error('chunk failed'),
    );
    await useLocaleStore.getState().recoverInitialLocale();
    useLocaleStore.getState().setTextDirection('auto');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('ignores a stale startup rejection after an interactive choice', async () => {
    const pending = deferredLocale();
    vi.spyOn(localeApplication, 'applyDocumentLocale')
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(undefined);
    hydrate();
    await Promise.resolve();
    await useLocaleStore.getState().setLocale('fr');
    pending.reject(new Error('old startup failed'));
    await Promise.resolve();
    await Promise.resolve();
    expect(useLocaleStore.getState()).toMatchObject({
      locale: 'fr',
      isLocaleReady: true,
    });
  });

  it('keeps readiness true while switching and lets the latest choice win', async () => {
    const first = deferredLocale();
    const second = deferredLocale();
    vi.spyOn(localeApplication, 'applyDocumentLocale')
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    useLocaleStore.setState({ isLocaleReady: true, locale: 'en' });
    const older = useLocaleStore.getState().setLocale('ar');
    const newer = useLocaleStore.getState().setLocale('fr');
    expect(useLocaleStore.getState().isLocaleReady).toBe(true);
    second.resolve();
    await newer;
    first.resolve();
    await older;
    expect(useLocaleStore.getState()).toMatchObject({
      locale: 'fr',
      isLocaleReady: true,
    });
  });

  it('does not change an already-ready interactive locale during recovery', async () => {
    useLocaleStore.setState({ locale: 'fr', isLocaleReady: true });
    const change = vi.spyOn(i18n, 'changeLanguage');
    await useLocaleStore.getState().recoverInitialLocale();
    expect(change).not.toHaveBeenCalled();
    expect(useLocaleStore.getState().locale).toBe('fr');
  });

  it('does not let late storage overwrite recovered language or readiness', async () => {
    const previousStorage = useLocaleStore.persist.getOptions().storage;
    const stored = {
      state: {
        ...useLocaleStore.getState(),
        locale: 'ar' as const,
        timeZone: 'UTC' as const,
        textDirection: 'rtl' as const,
      },
      version: 8,
    };
    let release!: (value: typeof stored) => void;
    useLocaleStore.persist.setOptions({
      storage: {
        getItem: () =>
          new Promise<typeof stored>((resolve) => {
            release = resolve;
          }),
        setItem: vi.fn(),
        removeItem: vi.fn(),
      },
    });
    // Nothing was read yet, so the store holds its default language.
    useLocaleStore.setState({ locale: 'en' });
    try {
      const hydration = useLocaleStore.persist.rehydrate();
      await useLocaleStore.getState().recoverInitialLocale();
      release(stored);
      await hydration;
      await Promise.resolve();
      expect(useLocaleStore.getState()).toMatchObject({
        locale: 'en',
        isLocaleReady: true,
        timeZone: 'UTC',
        formatLocale: 'ja-JP',
      });
      expect(i18n.language).toBe('en');
      expect(document.documentElement.dir).toBe('rtl');
    } finally {
      useLocaleStore.persist.setOptions({ storage: previousStorage });
    }
  });

  it('does not persist runtime readiness or recovery actions', () => {
    const persisted = useLocaleStore.persist
      .getOptions()
      .partialize?.(useLocaleStore.getState());
    expect(persisted).not.toHaveProperty('isLocaleReady');
    expect(persisted).not.toHaveProperty('recoverInitialLocale');
  });

  it('cancels pending loader transitions on hydration, interactive choice, and recovery', async () => {
    const cancel = vi.spyOn(namespaceLoader, 'cancelLocaleTransition');
    vi.spyOn(localeApplication, 'applyDocumentLocale').mockResolvedValue(undefined);
    hydrate();
    await vi.waitFor(() => expect(useLocaleStore.getState().isLocaleReady).toBe(true));
    expect(cancel).toHaveBeenCalledTimes(1);
    await useLocaleStore.getState().setLocale('fr');
    expect(cancel).toHaveBeenCalledTimes(2);
    useLocaleStore.setState({ isLocaleReady: false });
    await useLocaleStore.getState().recoverInitialLocale();
    // The recovery, and the saved language it then loads behind the screen.
    expect(cancel).toHaveBeenCalledTimes(4);
  });
});
