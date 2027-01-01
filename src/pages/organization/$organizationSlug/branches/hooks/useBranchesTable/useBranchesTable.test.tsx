import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { Branch } from '@/shared/api/app/app-schema.ts';

import type { BranchRow } from '../useBranchRows/index.ts';
import { useBranchesTable } from './useBranchesTable.tsx';

const ROW: BranchRow = {
  branch: {
    id: 'b-vesu',
    name: 'Vesu',
    tone: 'sky',
    isMain: false,
    active: false,
    addressLine1: 'Shop 12, Rajhans Platinum',
    phone: '',
    email: '',
    workingDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
    opensAt: '11:00',
    closesAt: '20:00',
  } as unknown as Branch,
  team: [],
  defaults: [],
};

describe('useBranchesTable (users.md:83–93)', () => {
  it('lays out Branch · Address · Contact · Opening hours · Team · Default people · Status, none sortable', () => {
    const { result } = renderHook(() => useBranchesTable([ROW]));
    const columns = result.current.getAllLeafColumns();
    expect(columns.map((column) => column.id)).toEqual([
      'branch',
      'address',
      'contact',
      'hours',
      'team',
      'defaults',
      'status',
    ]);
    expect(columns.some((column) => column.getCanSort())).toBe(false);
    expect(result.current.getRowModel().rows[0]?.id).toBe('b-vesu');
  });

  it('folds each column to its words — Team to nothing, an empty phone to "—"', () => {
    const { result } = renderHook(() => useBranchesTable([ROW]));
    const fold = (id: string) =>
      result.current.getColumn(id)?.columnDef.meta?.foldValue?.(ROW);
    expect(fold('contact')).toBe('—');
    expect(fold('hours')).toBe('Mon–Sat · 11:00–20:00');
    expect(fold('team')).toBeNull();
    expect(fold('defaults')).toBe('Not set');
    expect(fold('status')).toMatchObject({ value: 'Closed' });
  });

  // Folded on a narrow tablet, a cell's second line stays in the meta line (bug 136); the
  // downloaded file keeps the one value each column had before.
  it('folds the Main pill, the email and every default person; the file keeps one value', () => {
    const main: BranchRow = {
      branch: {
        ...ROW.branch,
        isMain: true,
        phone: '+917490020099',
        email: 'vesu@example.com',
      },
      team: [],
      defaults: [
        { role: 'doctor', member: { name: 'Nisha Shah' } },
        { role: 'desk', member: { name: 'Ravi Kumar' } },
      ] as unknown as BranchRow['defaults'],
    };
    const { result } = renderHook(() => useBranchesTable([main]));
    const meta = (id: string) => result.current.getColumn(id)?.columnDef.meta;
    expect(meta('branch')?.foldValue?.(main)).toBe('Vesu · Main');
    expect(meta('branch')?.exportValue?.(main)).toBe('Vesu');
    expect(meta('contact')?.foldValue?.(main)).toMatch(
      / · \u2066vesu@example\.com\u2069$/,
    );
    expect(meta('contact')?.exportValue?.(main)).not.toContain('vesu@example.com');
    const defaults = meta('defaults')?.foldValue?.(main);
    expect(defaults).toContain('Nisha Shah');
    expect(defaults).toContain(', ');
    expect(defaults).toContain('Ravi Kumar');
    expect(meta('defaults')?.exportValue?.(main)).not.toContain('Ravi Kumar');
  });
});
