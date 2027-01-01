import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { APP_TIME_ZONE, setAppTimeZone } from '@/shared/api/app/app-time-zone.ts';
import { useLocaleStore } from '@/shared/store/useLocaleStore/index.ts';

import { useLocaleFormat } from './useLocaleFormat.ts';

describe('useLocaleFormat', () => {
  afterEach(() => {
    act(() => {
      setAppTimeZone(APP_TIME_ZONE);
    });
    useLocaleStore.setState({
      locale: 'en',
      formatLocale: 'en-US',
      dateFormat: 'auto',
      hourCycle: 'auto',
      timeZone: 'auto',
      textDirection: 'auto',
      numberStyle: 'auto',
      currencyDisplay: 'auto',
      currencyCode: 'USD',
    });
  });

  it('formats currency with the active currency code', () => {
    useLocaleStore.setState({ formatLocale: 'en-US', currencyCode: 'USD' });
    const { result } = renderHook(() => useLocaleFormat());
    expect(result.current.formatCurrency(9900)).toContain('99');
  });

  it('exposes the derived locale experience for the active region', () => {
    useLocaleStore.setState({ locale: 'en', formatLocale: 'en-US' });
    const { result } = renderHook(() => useLocaleFormat());
    expect(result.current.direction).toBe('ltr');
    expect(result.current.firstDayOfWeek).toBe('sunday');
    expect(result.current.measurementSystem).toBe('imperial');
  });

  it('reflects a right-to-left language and a metric region', () => {
    const { result, rerender } = renderHook(() => useLocaleFormat());
    act(() => {
      useLocaleStore.setState({
        locale: 'ar',
        formatLocale: 'de-DE',
        textDirection: 'auto',
      });
    });
    rerender();
    expect(result.current.direction).toBe('rtl');
    expect(result.current.firstDayOfWeek).toBe('monday');
    expect(result.current.measurementSystem).toBe('metric');
  });

  it('honours a forced LTR direction preference over Arabic', () => {
    useLocaleStore.setState({ locale: 'ar', textDirection: 'ltr' });
    const { result } = renderHook(() => useLocaleFormat());
    expect(result.current.direction).toBe('ltr');
  });

  it('reads an instant in the clinic’s timezone, whatever the computer’s, until one is picked', () => {
    useLocaleStore.setState({ formatLocale: 'en-US' });
    const { result } = renderHook(() => useLocaleFormat());
    // 28 Dec, 6:13:24 PM in the clinic; 2 AM on 20 Dec there is still the 19th in UTC.
    expect(result.current.formatDate('2026-12-28T12:43:24.000Z')).toMatch(
      /12\/28\/2026, 06:13:24\sPM/u,
    );
    const day = { day: 'numeric', month: 'short' } as const;
    expect(result.current.formatDate('2026-12-19T20:30:00.000Z', day)).toBe('Dec 20');
    act(() => useLocaleStore.setState({ timeZone: 'America/New_York' }));
    expect(result.current.formatDate('2026-12-19T20:30:00.000Z', day)).toBe('Dec 19');
  });

  it('formats dates in the selected timezone', () => {
    const sample = '2026-06-25T14:30:45.000Z';
    useLocaleStore.setState({
      formatLocale: 'en-US',
      dateFormat: 'time',
      hourCycle: 'h23',
      timeZone: 'Asia/Tokyo',
    });
    const { result, rerender } = renderHook(() => useLocaleFormat());
    const tokyo = result.current.formatDate(sample);
    act(() => {
      useLocaleStore.setState({ timeZone: 'America/New_York' });
    });
    rerender();
    const nyc = result.current.formatDate(sample);
    expect(tokyo).not.toBe(nyc);
  });

  describe("with no zone picked, the clinic's own Timezone (Settings › Clinic)", () => {
    // 09:59 UTC: 13:59 in Dubai, 15:29 in India.
    const at = '2026-10-03T09:59:00.000Z';
    const clockOptions: Intl.DateTimeFormatOptions = {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    };

    it('shows a Dubai clinic’s time, not India’s', () => {
      useLocaleStore.setState({ formatLocale: 'en-GB', timeZone: 'auto' });
      setAppTimeZone('Asia/Dubai');
      const { result } = renderHook(() => useLocaleFormat());
      expect(result.current.prefs.timeZone).toBe('Asia/Dubai');
      expect(result.current.formatDate(at, clockOptions)).toBe('13:59');
    });

    it('keeps India time for an India clinic, and a zone the viewer picked', () => {
      useLocaleStore.setState({ formatLocale: 'en-GB', timeZone: 'auto' });
      const { result } = renderHook(() => useLocaleFormat());
      expect(result.current.formatDate(at, clockOptions)).toBe('15:29');
      setAppTimeZone('Asia/Dubai');
      act(() => useLocaleStore.setState({ timeZone: 'Asia/Tokyo' }));
      expect(result.current.formatDate(at, clockOptions)).toBe('18:59');
    });

    it('moves with a zone changed in Settings, without a reload', () => {
      useLocaleStore.setState({ formatLocale: 'en-GB', timeZone: 'auto' });
      const { result } = renderHook(() => useLocaleFormat());
      expect(result.current.formatDate(at, clockOptions)).toBe('15:29');
      act(() => {
        setAppTimeZone('Asia/Dubai');
      });
      expect(result.current.formatDate(at, clockOptions)).toBe('13:59');
    });
  });
});
