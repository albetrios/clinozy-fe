import { create } from 'zustand';

import {
  applyDocumentDirection,
  applyDocumentLocale,
} from '@/lib/i18n/apply-document-locale.ts';
import i18n from '@/lib/i18n/i18n.ts';
import {
  getBuildLocaleProfile,
  I18N_BUILD_UI_LOCALE,
} from '@/lib/i18n/i18n-resources.ts';
import {
  type CurrencyCode,
  type CurrencyDisplayPreference,
  type DateFormatPreference,
  DEFAULT_CURRENCY_CODE,
  DEFAULT_CURRENCY_DISPLAY,
  DEFAULT_DATE_FORMAT,
  DEFAULT_FORMAT_LOCALE,
  DEFAULT_HOUR_CYCLE,
  DEFAULT_NUMBER_STYLE,
  DEFAULT_TEXT_DIRECTION,
  DEFAULT_TIME_ZONE,
  defaultCurrencyForFormatLocale,
  defaultFormatLocaleForUi,
  type FormatLocaleTag,
  type HourCyclePreference,
  isInIndia,
  normalizeCurrencyCode,
  normalizeCurrencyDisplayPreference,
  normalizeDateFormatPreference,
  normalizeFormatLocaleTag,
  normalizeHourCyclePreference,
  normalizeNumberStylePreference,
  normalizeTextDirectionPreference,
  normalizeTimeZonePreference,
  type NumberStylePreference,
  resolvedTextDirection,
  type TextDirectionPreference,
  type TimeZonePreference,
} from '@/lib/i18n/intl-config.ts';
import {
  cancelLocaleTransition,
  markLocaleBehindScreen,
  preloadLocaleIdle,
} from '@/lib/i18n/load-namespace.ts';
import { DEFAULT_LOCALE, type I18nLocale, isI18nLocale } from '@/lib/i18n/locales.ts';
import { getAppTimeZone } from '@/shared/api/app/app-time-zone.ts';
import { persistAcrossTabs } from '@/shared/store/persistAcrossTabs/index.ts';

interface LocaleStore {
  isLocaleReady: boolean;
  recoverInitialLocale: () => Promise<void>;
  /** The language on the screen. */
  locale: I18nLocale;
  /**
   * The device's saved language while it is not the one on the screen: another tab picked it
   * and its copy is still loading, or startup fell back to English. Storage keeps this one.
   */
  savedLocale: I18nLocale | null;
  formatLocale: FormatLocaleTag;
  dateFormat: DateFormatPreference;
  hourCycle: HourCyclePreference;
  timeZone: TimeZonePreference;
  textDirection: TextDirectionPreference;
  numberStyle: NumberStylePreference;
  currencyDisplay: CurrencyDisplayPreference;
  currencyCode: CurrencyCode;
  setLocale: (locale: I18nLocale) => Promise<void>;
  setFormatLocale: (formatLocale: FormatLocaleTag) => void;
  setDateFormat: (dateFormat: DateFormatPreference) => void;
  setHourCycle: (hourCycle: HourCyclePreference) => void;
  setTimeZone: (timeZone: TimeZonePreference) => void;
  setTextDirection: (textDirection: TextDirectionPreference) => void;
  setNumberStyle: (numberStyle: NumberStylePreference) => void;
  setCurrencyDisplay: (currencyDisplay: CurrencyDisplayPreference) => void;
  setCurrencyCode: (currencyCode: CurrencyCode) => void;
}

function initialLocaleState(): Pick<
  LocaleStore,
  | 'locale'
  | 'formatLocale'
  | 'dateFormat'
  | 'hourCycle'
  | 'timeZone'
  | 'textDirection'
  | 'numberStyle'
  | 'currencyDisplay'
  | 'currencyCode'
> {
  const profile = getBuildLocaleProfile();
  if (profile) {
    return {
      ...profile,
      timeZone: DEFAULT_TIME_ZONE,
      textDirection: DEFAULT_TEXT_DIRECTION,
    };
  }
  return {
    locale: DEFAULT_LOCALE,
    formatLocale: DEFAULT_FORMAT_LOCALE,
    dateFormat: DEFAULT_DATE_FORMAT,
    hourCycle: DEFAULT_HOUR_CYCLE,
    timeZone: DEFAULT_TIME_ZONE,
    textDirection: DEFAULT_TEXT_DIRECTION,
    numberStyle: DEFAULT_NUMBER_STYLE,
    currencyDisplay: DEFAULT_CURRENCY_DISPLAY,
    currencyCode: DEFAULT_CURRENCY_CODE,
  };
}

/** The region English started in up to version 7, before India (bug 47). */
const FORMER_START_REGION: FormatLocaleTag = 'en-US';

/**
 * Remembers that a person picked {@link FORMER_START_REGION} since. An older tab still open
 * writes the whole entry at version 7 again, where a pick looks like the old start.
 */
const FORMER_START_PICKED_KEY = 'locale-preference-former-start-picked';

/** Keep, or forget, that the former start region is the person's own pick. */
function rememberRegionPick(formatLocale: FormatLocaleTag) {
  try {
    if (formatLocale === FORMER_START_REGION)
      localStorage.setItem(FORMER_START_PICKED_KEY, 'true');
    else localStorage.removeItem(FORMER_START_PICKED_KEY);
  } catch {
    // Storage blocked: the entry itself was not kept there either.
  }
}

function isFormerStartPicked(): boolean {
  try {
    return localStorage.getItem(FORMER_START_PICKED_KEY) !== null;
  } catch {
    return false;
  }
}

/**
 * Up to version 7 English started in the United States with nobody picking it. On an Indian
 * device that start moves to India; a region or a currency somebody picked stays, and so does
 * the American start everywhere else and in a build made for the United States.
 */
function moveFormerStart(state: Partial<LocaleStore>): Partial<LocaleStore> {
  const isFormerStart =
    state.locale === 'en' && state.formatLocale === FORMER_START_REGION;
  if (
    !isFormerStart ||
    isFormerStartPicked() ||
    !isInIndia(state.timeZone) ||
    initialLocaleState().formatLocale === FORMER_START_REGION
  )
    return state;
  const formatLocale = defaultFormatLocaleForUi('en');
  const isStartCurrency =
    state.currencyCode === defaultCurrencyForFormatLocale(FORMER_START_REGION);
  return {
    ...state,
    formatLocale,
    ...(isStartCurrency
      ? { currencyCode: defaultCurrencyForFormatLocale(formatLocale) }
      : {}),
  };
}

/**
 * Bumps on every locale apply — boot rehydrate, build-lock, and `setLocale`
 * alike — so a slower earlier apply cannot win the race and flip `<html>` +
 * i18next back after a newer one has landed.
 */
let localeApplyGeneration = 0;

/** Claims the current apply generation; the returned predicate reports staleness. */
function beginLocaleApply(): () => boolean {
  cancelLocaleTransition();
  markLocaleBehindScreen(undefined);
  const generation = ++localeApplyGeneration;
  return () => generation !== localeApplyGeneration;
}

/** Initial readiness includes translations, not just persisted preferences. */
async function applyInitialLocale(
  state: LocaleStore | undefined,
  isStale: () => boolean,
) {
  if (isStale()) {
    const current = useLocaleStore.getState();
    applyDocumentDirection(resolvedTextDirection(current.textDirection, current.locale));
    return;
  }
  if (!state) {
    await useLocaleStore.getState().recoverInitialLocale();
    return;
  }
  const locale = getBuildLocaleProfile()?.locale ?? state.locale;
  try {
    await applyDocumentLocale(locale, state.textDirection, isStale);
    if (!isStale()) useLocaleStore.setState({ locale, isLocaleReady: true });
  } catch {
    if (!isStale()) await useLocaleStore.getState().recoverInitialLocale();
  }
}

/**
 * Put the saved language on the screen once its copy is here, unless a newer choice wins
 * meanwhile. Until then rooms open in the language on the screen and never wait for it.
 */
async function applySavedLocale() {
  const { savedLocale, locale, textDirection } = useLocaleStore.getState();
  const target = savedLocale ?? locale;
  const isStale = beginLocaleApply();
  markLocaleBehindScreen(target);
  try {
    await applyDocumentLocale(target, textDirection, isStale);
    if (isStale()) return;
    // Checked in the updater: this very change may first take a still newer language.
    useLocaleStore.setState((state) =>
      (state.savedLocale ?? state.locale) === target
        ? { locale: target, savedLocale: null, isLocaleReady: true }
        : {},
    );
    applyStoredDirection();
  } catch {
    // Its copy did not load: the screen keeps its language, storage the saved one.
    if (!isStale()) await useLocaleStore.getState().recoverInitialLocale();
  }
}

function applyStoredDirection() {
  const { textDirection, locale } = useLocaleStore.getState();
  applyDocumentDirection(resolvedTextDirection(textDirection, locale));
}

/**
 * The device's language and regional formats. Tabs share one entry and never undo each
 * other's choices (`persistAcrossTabs`); a language picked in another tab is switched to here.
 */
export const useLocaleStore = create<LocaleStore>()(
  persistAcrossTabs(
    (set, get) => ({
      ...initialLocaleState(),
      savedLocale: null,
      isLocaleReady: false,
      recoverInitialLocale: async () => {
        if (get().isLocaleReady) return;
        const isStale = beginLocaleApply();
        // Recovery uses bundled resources, never another deferred namespace fetch.
        await i18n.changeLanguage(I18N_BUILD_UI_LOCALE);
        if (isStale()) return;
        if (typeof document !== 'undefined')
          document.documentElement.lang = I18N_BUILD_UI_LOCALE;
        applyDocumentDirection(
          resolvedTextDirection(get().textDirection, I18N_BUILD_UI_LOCALE),
        );
        // The saved language stays saved: a slow start here must not switch every tab. A build
        // with one fixed language has no other to keep.
        set((state) => {
          const saved = getBuildLocaleProfile()
            ? I18N_BUILD_UI_LOCALE
            : (state.savedLocale ?? state.locale);
          return {
            locale: I18N_BUILD_UI_LOCALE,
            savedLocale: saved === I18N_BUILD_UI_LOCALE ? null : saved,
            isLocaleReady: true,
          };
        });
        // Late, not lost: it takes over as soon as its copy arrives (bug 85).
        if (get().savedLocale) void applySavedLocale();
      },
      setLocale: async (locale) => {
        const isStale = beginLocaleApply();
        await applyDocumentLocale(locale, get().textDirection, isStale);
        if (isStale()) return;
        // Language carries regional format + currency. Timezone is left alone —
        // clobbering `auto` or a user pick with a region default caused silent
        // calendar day shifts once display TZ was wired into formatters.
        const formatLocale = defaultFormatLocaleForUi(locale);
        rememberRegionPick(formatLocale);
        set({
          locale,
          savedLocale: null,
          isLocaleReady: true,
          formatLocale,
          currencyCode: defaultCurrencyForFormatLocale(formatLocale),
        });
        preloadLocaleIdle(locale);
      },
      // Region snaps currency. Timezone is never clobbered — same posture as setLocale.
      setFormatLocale: (formatLocale) => {
        rememberRegionPick(formatLocale);
        set({
          formatLocale,
          currencyCode: defaultCurrencyForFormatLocale(formatLocale),
        });
      },
      setDateFormat: (dateFormat) => set({ dateFormat }),
      setHourCycle: (hourCycle) => set({ hourCycle }),
      setTimeZone: (timeZone) => set({ timeZone }),
      setTextDirection: (textDirection) => {
        set({ textDirection });
        applyDocumentDirection(resolvedTextDirection(textDirection, get().locale));
      },
      setNumberStyle: (numberStyle) => set({ numberStyle }),
      setCurrencyDisplay: (currencyDisplay) => set({ currencyDisplay }),
      setCurrencyCode: (currencyCode) => set({ currencyCode }),
    }),
    {
      name: 'locale-preference',
      version: 8,
      merge: (persisted, current) => ({
        ...current,
        ...(persisted as Partial<LocaleStore>),
        // An older tab may save a format no longer offered into an entry of this version.
        dateFormat: normalizeDateFormatPreference(
          (persisted as Partial<LocaleStore> | undefined)?.dateFormat ??
            current.dateFormat,
        ),
        // Late storage cannot undo timeout recovery or a newer language choice.
        ...(current.isLocaleReady ? { locale: current.locale } : {}),
        isLocaleReady: current.isLocaleReady,
        recoverInitialLocale: current.recoverInitialLocale,
      }),
      migrate: (persisted, version) => {
        const saved = persisted as Partial<LocaleStore> | undefined;
        if (!saved || typeof saved !== 'object') {
          return {
            locale: DEFAULT_LOCALE,
            formatLocale: DEFAULT_FORMAT_LOCALE,
            dateFormat: DEFAULT_DATE_FORMAT,
            hourCycle: DEFAULT_HOUR_CYCLE,
            timeZone: DEFAULT_TIME_ZONE,
            textDirection: DEFAULT_TEXT_DIRECTION,
            numberStyle: DEFAULT_NUMBER_STYLE,
            currencyDisplay: DEFAULT_CURRENCY_DISPLAY,
            currencyCode: DEFAULT_CURRENCY_CODE,
          };
        }
        const state = version < 8 ? moveFormerStart(saved) : saved;
        const locale = isI18nLocale(state.locale ?? '') ? state.locale : DEFAULT_LOCALE;
        return {
          locale,
          formatLocale: normalizeFormatLocaleTag(state.formatLocale, locale),
          dateFormat: normalizeDateFormatPreference(state.dateFormat),
          hourCycle: normalizeHourCyclePreference(state.hourCycle),
          timeZone: normalizeTimeZonePreference(state.timeZone),
          textDirection: normalizeTextDirectionPreference(state.textDirection),
          numberStyle: normalizeNumberStylePreference(state.numberStyle),
          currencyDisplay: normalizeCurrencyDisplayPreference(state.currencyDisplay),
          currencyCode: normalizeCurrencyCode(state.currencyCode),
        };
      },
      partialize: (state) => ({
        locale: state.savedLocale ?? state.locale,
        formatLocale: state.formatLocale,
        dateFormat: state.dateFormat,
        hourCycle: state.hourCycle,
        timeZone: state.timeZone,
        textDirection: state.textDirection,
        numberStyle: state.numberStyle,
        currencyDisplay: state.currencyDisplay,
        currencyCode: state.currencyCode,
      }),
      onRehydrateStorage: () => {
        const isStale = beginLocaleApply();
        return (state) => {
          // Synchronous hydration runs inside create(), before the store binding exists.
          queueMicrotask(() => {
            void applyInitialLocale(state, isStale);
          });
        };
      },
    },
    {
      // The other tab's formats at once; its language once its copy is here. A build with
      // one fixed language has no other to take.
      take: (stored, current) => ({
        ...current,
        ...stored,
        locale: current.locale,
        savedLocale:
          getBuildLocaleProfile() || stored.locale === current.locale
            ? null
            : (stored.locale ?? null),
      }),
      onTaken: (previous) => {
        // After the change that took the copy, which may itself be a language choice.
        queueMicrotask(() => {
          if (useLocaleStore.getState().savedLocale === previous.savedLocale)
            applyStoredDirection();
          else void applySavedLocale();
        });
      },
      hot: import.meta.hot,
    },
  ),
);

/**
 * Current regional formatting prefs (for Intl formatters). With no zone picked, instants are read in
 * the clinic's own Timezone (Settings › Clinic — `clinicTimeZone`, by default `getAppTimeZone()` at
 * the call; a hook passes the one it subscribed to): named here,
 * once, so no page, card or export falls back to the computer's zone. The clinic's zone is any IANA
 * zone the server accepts — Intl takes it as it takes the picker's, and only a known one is in force.
 */
export function localeFormatPrefs(
  state: Pick<
    LocaleStore,
    | 'locale'
    | 'formatLocale'
    | 'dateFormat'
    | 'hourCycle'
    | 'timeZone'
    | 'numberStyle'
    | 'currencyDisplay'
    | 'currencyCode'
  >,
  clinicTimeZone: string = getAppTimeZone(),
) {
  return {
    locale: state.locale,
    formatLocale: state.formatLocale,
    dateFormat: state.dateFormat,
    hourCycle: state.hourCycle,
    timeZone: (state.timeZone === 'auto'
      ? clinicTimeZone
      : state.timeZone) as TimeZonePreference,
    numberStyle: state.numberStyle,
    currencyDisplay: state.currencyDisplay,
    currencyCode: state.currencyCode,
  };
}
