import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { useLocaleStore } from '@/shared/store/useLocaleStore/index.ts';

import { useTourFormat } from './tour-format.ts';

/** 23:05 on Tuesday 27 October, on the viewer's own clock. */
const LATE = new Date(2026, 9, 27, 23, 5);

const plain = (text: string) => text.replace(/\s/gu, ' ');

describe('useTourFormat', () => {
  afterEach(() =>
    useLocaleStore.setState({
      formatLocale: 'en-US',
      hourCycle: 'auto',
      timeZone: 'auto',
    }),
  );

  it.each(['auto', 'Pacific/Auckland'] as const)(
    'keeps the viewer’s own day and time with the %s zone',
    (timeZone) => {
      useLocaleStore.setState({ formatLocale: 'en-US', timeZone });
      const { result } = renderHook(() => useTourFormat());
      expect(plain(result.current.time(LATE))).toBe('11:05 PM');
      expect(result.current.weekday(LATE)).toBe('Tuesday');
      expect(result.current.dayMonth(LATE)).toBe('October 27');
    },
  );

  it('follows the picked clock', () => {
    useLocaleStore.setState({ formatLocale: 'en-US', hourCycle: 'h23' });
    const { result } = renderHook(() => useTourFormat());
    expect(result.current.time(LATE)).toBe('23:05');
  });
});
