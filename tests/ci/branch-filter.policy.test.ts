import { globSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

/**
 * A room filters by the open branches of the header's choice, `useBranchFilter()` — never by the
 * saved choice itself, which may name a branch that has closed since and would empty the room
 * (Round 1 bug 29). The saved choice is read raw only to pick a default branch
 * (`defaultBranchId`, which drops closed ones too) and by the files that own it.
 */
const OWNERS = [
  'src/shared/api/app/preferences-api.ts',
  'src/shared/app/app-branch.ts',
  'src/shared/hooks/useBranchFilter/useBranchFilter.ts',
  // The branch hours follow the default branch.
  'src/shared/hooks/useBranchHours/useBranchHours.ts',
  // The picker writes it.
  'src/shared/layouts/AppLayout/components/BranchPicker/BranchPicker.tsx',
  // Day close picks one open branch from it.
  'src/pages/organization/$organizationSlug/payments/components/DayCloseDrawer/day-close-view.ts',
  'src/pages/organization/$organizationSlug/payments/components/DayCloseDrawer/DayCloseDrawer.tsx',
  // Start visit reads it at the click (not the render) and picks one open branch from it through
  // `openBranchFilter` — a click before the header has loaded still starts at its branch (#162).
  'src/shared/hooks/useVisits/useVisits.ts',
];

const DEFAULT_BRANCH =
  /defaultBranchId\(\s*openBranches,\s*preferences\.branchFilter,?\s*\)/g;

describe('the saved branch choice', () => {
  it('filters no list: rooms read useBranchFilter()', () => {
    const files = globSync('src/**/*.{ts,tsx}').filter(
      (file) => !(file.includes('.test.') || OWNERS.includes(file)),
    );
    expect(files.length).toBeGreaterThan(500);
    const raw = files.filter((file) =>
      readFileSync(file, 'utf8').replace(DEFAULT_BRANCH, '').includes('.branchFilter'),
    );
    expect(raw).toEqual([]);
  });

  it('is waited for: a room reads nothing before the open branches are known', () => {
    // Offerings only picks the branch prices are shown for; nothing is read by it.
    const PRICES_ONLY =
      'offerings/shared/hooks/useOfferingsCatalogue/useOfferingsCatalogue.ts';
    const hasty = globSync('src/**/*.{ts,tsx}')
      .filter((file) => !(file.includes('.test.') || file.endsWith(PRICES_ONLY)))
      .filter((file) =>
        /const \{ branchIds \} = useBranchFilter\(\)/.test(readFileSync(file, 'utf8')),
      );
    expect(hasty).toEqual([]);
  });
});
