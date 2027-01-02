import { describe, expect, it } from 'vitest';

import { validatePatientFileSearch } from './patient-id.search.ts';

describe('the patient file’s search params', () => {
  it('keeps a known `activity` and drops anything else', () => {
    expect(validatePatientFileSearch({ activity: 'open' })).toEqual({ activity: 'open' });
    expect(validatePatientFileSearch({ activity: 'closed' })).toEqual({
      activity: 'closed',
    });
    expect(validatePatientFileSearch({ activity: 'wide' })).toEqual({
      activity: undefined,
    });
    expect(validatePatientFileSearch({})).toEqual({ activity: undefined });
  });

  it('keeps `visit=open` for the visit flow and drops any other value (L-49)', () => {
    expect(validatePatientFileSearch({ visit: 'open' })).toStrictEqual({
      activity: undefined,
      visit: 'open',
    });
    expect(validatePatientFileSearch({ visit: 'closed' }).visit).toBeUndefined();
    expect(validatePatientFileSearch({ visit: ['open'] }).visit).toBeUndefined();
  });

  it('keeps the visit a link names (`appointment`, bug 187) and never answers for a bad one', () => {
    const visit = 'appt_priyapeel000000000000';
    expect(
      validatePatientFileSearch({ visit: 'open', appointment: visit }),
    ).toStrictEqual({
      activity: undefined,
      visit: 'open',
      appointment: visit,
    });
    // No key at all, so a section's own reading of it (Photos' `none`) passes through.
    expect('appointment' in validatePatientFileSearch({ appointment: 'none' })).toBe(
      false,
    );
    expect('appointment' in validatePatientFileSearch({ appointment: 'pat_x' })).toBe(
      false,
    );
    expect('appointment' in validatePatientFileSearch({})).toBe(false);
  });
});
