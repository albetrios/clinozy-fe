import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { useLocaleStore } from '@/shared/store/useLocaleStore/index.ts';

import { useNumberMarks } from './useNumberMarks.ts';

const stored = useLocaleStore.getState();
afterEach(() =>
  act(() =>
    useLocaleStore.setState({ locale: stored.locale, formatLocale: stored.formatLocale }),
  ),
);

describe('useNumberMarks', () => {
  it('follows the format locale, not the language, and stays the same object', () => {
    act(() => useLocaleStore.setState({ locale: 'de', formatLocale: 'en-IN' }));
    const { result, rerender } = renderHook(() => useNumberMarks());
    const english = result.current;
    expect(english.decimal).toBe('.');
    rerender();
    expect(result.current).toBe(english);
    act(() => useLocaleStore.setState({ formatLocale: 'de-DE' }));
    expect(result.current).toEqual({ decimal: ',', groups: ['.'] });
  });
});
