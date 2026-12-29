import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import {
  applyDocumentDirection,
  applyDocumentLocale,
} from '@/lib/i18n/apply-document-locale.ts';
import { uiLocaleFromBcp47 } from '@/lib/i18n/build-config.ts';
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
  markLocaleLate,
  preloadLocaleIdle,
} from '@/lib/i18n/load-namespace.ts';
import { DEFAULT_LOCALE, type I18nLocale, isI18nLocale } from '@/lib/i18n/locales.ts';

interface LocaleStore {
  isLocaleReady: boolean;
  /** A language was picked since the page opened: late storage never undoes it. */
  isLocaleChosen: boolean;
  /** The screen is in the bundled language, not the chosen one: its copy is late or failed. */
  isLocaleLate: boolean;
  recoverInitialLocale: () => Promise<void>;
  locale: I18nLocale;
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

/**
 * Bumps on every locale apply — boot rehydrate, build-lock, and `setLocale`
 * alike — so a slower earlier apply cannot win the race and flip `<html>` +
 * i18next back after a newer one has landed.
 */
let localeApplyGeneration = 0;

/** The direction of the language on screen, which a start in English may differ from the choice. */
const shownDirection = (preference: TextDirectionPreference) =>
  resolvedTextDirection(preference, uiLocaleFromBcp47(i18n.language));

/** Claims the current apply generation; the returned predicate reports staleness. */
function beginLocaleApply(): () => boolean {
  cancelLocaleTransition();
  markLocaleLate(undefined);
  const generation = ++localeApplyGeneration;
  return () => generation !== localeApplyGeneration;
}

/**
 * Bring the screen to the language the person chose after a start in English: at once when its
 * copy is there, else when it arrives. A copy that fails again leaves English up until the next
 * start — the choice itself is never touched (bug 85).
 */
async function showChosenLocale(isStale: () => boolean): Promise<void> {
  const { locale, textDirection } = useLocaleStore.getState();
  if (locale === uiLocaleFromBcp47(i18n.language)) return;
  // Until it lands, rooms open in the language on screen instead of waiting for this one.
  markLocaleLate(locale);
  useLocaleStore.setState({ isLocaleLate: true });
  try {
    await applyDocumentLocale(locale, textDirection, isStale);
  } catch {
    return;
  }
  if (isStale()) return;
  markLocaleLate(undefined);
  useLocaleStore.setState({ isLocaleLate: false });
  // The direction may have been changed while the copy was on its way.
  const { textDirection: current } = useLocaleStore.getState();
  applyDocumentDirection(resolvedTextDirection(current, locale));
}

/** Initial readiness includes translations, not just persisted preferences. */
async function applyInitialLocale(
  state: LocaleStore | undefined,
  isStale: () => boolean,
) {
  if (isStale()) {
    const current = useLocaleStore.getState();
    if (current.isLocaleChosen) {
      applyDocumentDirection(
        resolvedTextDirection(current.textDirection, current.locale),
      );
      return;
    }
    // Storage answered after the start in English: the saved language is still the choice.
    applyDocumentDirection(shownDirection(current.textDirection));
    await showChosenLocale(beginLocaleApply());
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

export const useLocaleStore = create<LocaleStore>()(
  persist(
    (set, get) => ({
      ...initialLocaleState(),
      isLocaleReady: false,
      isLocaleChosen: false,
      isLocaleLate: false,
      // Starts the app in the bundled language when the chosen one is late or fails to load. It
      // is what the screen shows, never what the person chose: `locale` stays as saved, and the
      // screen follows it once its copy arrives.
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
        const built = getBuildLocaleProfile();
        set({ isLocaleReady: true, ...(built ? { locale: built.locale } : {}) });
        void showChosenLocale(isStale);
      },
      setLocale: async (locale) => {
        set({ isLocaleChosen: true });
        const isStale = beginLocaleApply();
        try {
          await applyDocumentLocale(locale, get().textDirection, isStale);
        } catch (error) {
          // Still in English at the start, and this pick failed too: rooms go on opening in it.
          if (!isStale() && get().isLocaleLate) markLocaleLate(get().locale);
          throw error;
        }
        if (isStale()) return;
        // Language carries regional format + currency. Timezone is left alone —
        // clobbering `auto` or a user pick with a region default caused silent
        // calendar day shifts once display TZ was wired into formatters.
        const formatLocale = defaultFormatLocaleForUi(locale);
        set({
          locale,
          isLocaleReady: true,
          isLocaleLate: false,
          formatLocale,
          currencyCode: defaultCurrencyForFormatLocale(formatLocale),
        });
        preloadLocaleIdle(locale);
      },
      // Region snaps currency. Timezone is never clobbered — same posture as setLocale.
      setFormatLocale: (formatLocale) =>
        set({
          formatLocale,
          currencyCode: defaultCurrencyForFormatLocale(formatLocale),
        }),
      setDateFormat: (dateFormat) => set({ dateFormat }),
      setHourCycle: (hourCycle) => set({ hourCycle }),
      setTimeZone: (timeZone) => set({ timeZone }),
      setTextDirection: (textDirection) => {
        set({ textDirection });
        applyDocumentDirection(shownDirection(textDirection));
      },
      setNumberStyle: (numberStyle) => set({ numberStyle }),
      setCurrencyDisplay: (currencyDisplay) => set({ currencyDisplay }),
      setCurrencyCode: (currencyCode) => set({ currencyCode }),
    }),
    {
      name: 'locale-preference',
      version: 7,
      merge: (persisted, current) => ({
        ...current,
        ...(persisted as Partial<LocaleStore>),
        // Late storage cannot undo a newer language choice.
        ...(current.isLocaleChosen ? { locale: current.locale } : {}),
        isLocaleReady: current.isLocaleReady,
        isLocaleChosen: current.isLocaleChosen,
        isLocaleLate: current.isLocaleLate,
        recoverInitialLocale: current.recoverInitialLocale,
      }),
      migrate: (persisted) => {
        const state = persisted as Partial<LocaleStore> | undefined;
        if (!state || typeof state !== 'object') {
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
        locale: state.locale,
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
  ),
);

/** The language on screen: the chosen one, or the bundled one while that is late. */
export const shownLocale = (state: Pick<LocaleStore, 'locale' | 'isLocaleLate'>) =>
  state.isLocaleLate ? I18N_BUILD_UI_LOCALE : state.locale;

/** Current regional formatting prefs (for Intl formatters). */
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
) {
  return {
    locale: state.locale,
    formatLocale: state.formatLocale,
    dateFormat: state.dateFormat,
    hourCycle: state.hourCycle,
    timeZone: state.timeZone,
    numberStyle: state.numberStyle,
    currencyDisplay: state.currencyDisplay,
    currencyCode: state.currencyCode,
  };
}
