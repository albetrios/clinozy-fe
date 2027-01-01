import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { APP_TIME_ZONE, setAppTimeZone } from '@/shared/api/app/app-time-zone.ts';

import { useDayLabel } from './useDayLabel.ts';

describe('useDayLabel', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-03T04:30:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('names today "Today" and any other day by its date', () => {
    const { result } = renderHook(() => useDayLabel());
    expect(result.current('2026-10-03')).toBe('Today');
    expect(result.current('2026-09-24')).toBe('24 Sept');
    // Yesterday is a date unless asked for.
    expect(result.current('2026-10-02')).toBe('2 Oct');
  });

  it('names yesterday "Yesterday" for Day close’s titles', () => {
    const { result } = renderHook(() => useDayLabel({ yesterday: true }));
    expect(result.current('2026-10-03')).toBe('Today');
    expect(result.current('2026-10-02')).toBe('Yesterday');
    expect(result.current('2026-10-01')).toBe('1 Oct');
  });

  it('writes every day as its date when not relative ("3 entries on 3 Oct")', () => {
    const { result } = renderHook(() =>
      useDayLabel({ relative: false, yesterday: true }),
    );
    expect(result.current('2026-10-03')).toBe('3 Oct');
    expect(result.current('2026-10-02')).toBe('2 Oct');
  });

  it("names the clinic's own today, and moves with the clinic zone", () => {
    // 19:00 UTC: 00:30 on the 4th in India, 23:00 on the 3rd in Dubai.
    vi.setSystemTime(new Date('2026-10-03T19:00:00Z'));
    try {
      const { result } = renderHook(() => useDayLabel());
      expect(result.current('2026-10-04')).toBe('Today');
      act(() => {
        setAppTimeZone('Asia/Dubai');
      });
      expect(result.current('2026-10-03')).toBe('Today');
      expect(result.current('2026-10-04')).toBe('4 Oct');
    } finally {
      act(() => {
        setAppTimeZone(APP_TIME_ZONE);
      });
    }
  });
});
