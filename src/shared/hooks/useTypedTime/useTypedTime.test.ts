import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { useLocaleStore } from '@/shared/store/useLocaleStore/index.ts';

import { useTypedTime } from './useTypedTime.ts';

describe('useTypedTime', () => {
  afterEach(() =>
    useLocaleStore.setState({
      formatLocale: 'en-US',
      hourCycle: 'auto',
      timeZone: 'auto',
    }),
  );

  it.each([
    ['auto', '19:30'],
    ['h23', '19:30'],
    ['h12', '7:30 PM'],
  ] as const)('reads 19:30 on the %s clock as %s, in any timezone', (hourCycle, text) => {
    useLocaleStore.setState({ hourCycle, timeZone: 'America/New_York' });
    const { result } = renderHook(() => useTypedTime());
    expect(result.current('19:30').replace(/\s/gu, ' ')).toBe(text);
    expect(result.current('')).toBe('');
  });
});
