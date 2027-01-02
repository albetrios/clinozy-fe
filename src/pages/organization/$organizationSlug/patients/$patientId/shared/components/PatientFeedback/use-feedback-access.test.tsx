import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { Role } from '@/shared/api/app/app-schema.ts';
import { patientFile } from '@/tests/utils/patient-doubles.ts';

import {
  renderInPatientFile,
  resetPatientFile,
} from '../../../__tests__/integration/patient-file-test-router.tsx';
import { useFeedbackAccess } from './use-feedback-access.ts';

/** What the access answers, as text the test reads. */
function AccessProbe() {
  return <pre data-testid="access">{JSON.stringify(useFeedbackAccess())}</pre>;
}

async function accessOf(role: Role) {
  renderInPatientFile(<AccessProbe />, {
    file: patientFile(),
    role,
    section: 'timeline',
  });
  return JSON.parse((await screen.findByTestId('access')).textContent ?? '{}') as unknown;
}

afterEach(() => resetPatientFile());

describe('useFeedbackAccess', () => {
  it('lets Marketing log, edit and remove reviews — no check-ins (D83 (4), bug 165)', async () => {
    expect(await accessOf('marketing')).toEqual({
      readsCheckIns: false,
      checkIns: false,
      removeCheckIn: false,
      logReview: true,
      editReview: true,
      removeReview: true,
    });
  });

  it('lets the front desk log check-ins and reviews, not remove a check-in (VC8)', async () => {
    expect(await accessOf('front_desk')).toEqual({
      readsCheckIns: true,
      checkIns: true,
      removeCheckIn: false,
      logReview: true,
      editReview: true,
      removeReview: true,
    });
  });

  it('gives the Accountant nothing to log', async () => {
    expect(await accessOf('accountant')).toEqual({
      readsCheckIns: false,
      checkIns: false,
      removeCheckIn: false,
      logReview: false,
      editReview: false,
      removeReview: false,
    });
  });
});
