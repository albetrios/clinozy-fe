import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderTurning } from '@/tests/utils/render-turning.tsx';

import { SectionBehindForm } from './SectionBehindForm.tsx';

const pages = vi.hoisted(() => ({
  code: Promise.withResolvers<string>(),
  isOffline: true,
  isBroken: true,
}));
vi.mock('../../../patient-id.sections.ts', () => ({
  PATIENT_FILE_SECTION_CODE: {
    overview: async () => ({ default: () => <p>clinical notes</p> }),
    // Its code is still on its way.
    timeline: async () => {
      const text = await pages.code.promise;
      return { default: () => <p>{text}</p> };
    },
    // Its code cannot be downloaded.
    visits: async () => {
      if (pages.isOffline) {
        throw new TypeError('Failed to fetch dynamically imported module: /visits.js');
      }
      return { default: () => <p>visits page</p> };
    },
    // It throws.
    notes: async () => ({
      default: () => {
        if (pages.isBroken) throw new Error('broken page');
        return <p>notes page</p>;
      },
    }),
  },
}));

type Shown = 'overview' | 'timeline' | 'visits' | 'notes';

const overForm = (section: Shown): ReactNode => (
  <>
    <SectionBehindForm section={section} />
    <input aria-label="Last name" />
  </>
);

/** The form over the Clinical notes page, with a name typed in it. */
async function typeOver() {
  const user = userEvent.setup();
  const { turnTo } = renderTurning<Shown>('overview', overForm);
  expect(await screen.findByText('clinical notes')).toBeInTheDocument();
  const typed = screen.getByLabelText('Last name');
  await user.type(typed, 'Mehta');
  /** The very same field, with what was typed. */
  const expectKept = () => {
    expect(screen.getByLabelText('Last name')).toBe(typed);
    expect(typed).toBeVisible();
    expect(typed).toHaveValue('Mehta');
  };
  return { user, turnTo, expectKept };
}

describe('SectionBehindForm (bugs 45, 68)', () => {
  beforeEach(() => {
    pages.isOffline = true;
    pages.isBroken = true;
    // React repeats a caught error on the console.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('leaves the form over it on screen while another section loads', async () => {
    const { turnTo, expectKept } = await typeOver();
    await act(async () => turnTo('timeline'));
    expect(screen.getByText('clinical notes')).not.toBeVisible();
    expectKept();
    await act(async () => pages.code.resolve('overview page'));
    expect(screen.getByText('overview page')).toBeInTheDocument();
  });

  it.each([
    ['whose code cannot be downloaded', 'visits', 'Visits', 'visits page'],
    ['that throws', 'notes', 'Team notes', 'notes page'],
  ] as const)(
    'a page %s says so behind the form, and "Try again" brings it',
    async (_what, section, label, page) => {
      const { user, turnTo, expectKept } = await typeOver();
      await act(async () => turnTo(section));
      const said = await screen.findByTestId('patient-section-behind-error');
      expect(said).toHaveTextContent(label);
      expectKept();
      pages.isOffline = false;
      pages.isBroken = false;
      await user.click(within(said).getByRole('button'));
      expect(await screen.findByText(page)).toBeInTheDocument();
      expectKept();
    },
  );

  it('another section behind the form starts afresh after one that failed', async () => {
    const { turnTo, expectKept } = await typeOver();
    await act(async () => turnTo('notes'));
    await screen.findByTestId('patient-section-behind-error');
    await act(async () => turnTo('overview'));
    expect(await screen.findByText('clinical notes')).toBeVisible();
    expect(screen.queryByTestId('patient-section-behind-error')).toBeNull();
    expectKept();
  });
});
