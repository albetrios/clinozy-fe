import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AppointmentRow } from '@/shared/api/app/appointments-contracts.ts';

import { useCalendarRail } from './useCalendarRail.ts';

const clinic = vi.hoisted(() => ({
  branches: [] as { id: string; opensAt: string; closesAt: string }[],
  filter: [] as string[],
}));
vi.mock('@/shared/hooks/useBranches/index.ts', () => ({
  useBranches: () => ({ openBranches: clinic.branches }),
}));
vi.mock('@/shared/hooks/usePreferences/index.ts', () => ({
  usePreferences: () => ({ preferences: { branchFilter: clinic.filter } }),
}));

const railOf = (rows: Pick<AppointmentRow, 'startTime' | 'durationMin'>[] = []) =>
  renderHook(() => useCalendarRail(rows as AppointmentRow[])).result.current;

afterEach(() => {
  clinic.branches = [];
  clinic.filter = [];
});

describe('useCalendarRail (bug 31)', () => {
  it('shows 9 am to 10 pm until something needs more', () => {
    expect(railOf()).toEqual({ firstHour: 9, endHour: 22 });
    expect(railOf([{ startTime: '07:30', durationMin: 30 }]).firstHour).toBe(7);
  });

  it('follows the hours of the branches the header shows', () => {
    clinic.branches = [
      { id: 'early', opensAt: '07:00', closesAt: '14:00' },
      { id: 'late', opensAt: '11:00', closesAt: '23:00' },
    ];
    expect(railOf()).toEqual({ firstHour: 7, endHour: 23 });
    clinic.filter = ['late'];
    expect(railOf()).toEqual({ firstHour: 9, endHour: 23 });
  });
});
