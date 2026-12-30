import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode, use } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { renderTurning } from '@/tests/utils/render-turning.tsx';

import { SectionBehindForm } from './SectionBehindForm.tsx';

const pages = vi.hoisted(() => ({ code: Promise.withResolvers<string>() }));
vi.mock('../../../patient-id.sections.ts', () => {
  const Overview = () => <p>clinical notes</p>;
  // Its code is still on its way.
  const Timeline = () => <p>{use(pages.code.promise)}</p>;
  return { PATIENT_FILE_SECTION_PAGES: { overview: Overview, timeline: Timeline } };
});

const overForm = (section: 'overview' | 'timeline'): ReactNode => (
  <>
    <SectionBehindForm section={section} />
    <input aria-label="Last name" />
  </>
);

describe('SectionBehindForm (bugs 45, 68)', () => {
  it('shows the section it is given', () => {
    render(<SectionBehindForm section="overview" />);
    expect(screen.getByText('clinical notes')).toBeInTheDocument();
  });

  it('leaves the form over it on screen while another section loads', async () => {
    const { turnTo } = renderTurning<'overview' | 'timeline'>('overview', overForm);
    const typed = await screen.findByLabelText('Last name');
    await userEvent.setup().type(typed, 'Mehta');
    await act(async () => turnTo('timeline'));
    expect(screen.getByText('clinical notes')).not.toBeVisible();
    expect(screen.getByLabelText('Last name')).toBe(typed);
    expect(typed).toBeVisible();
    expect(typed).toHaveValue('Mehta');
    await act(async () => pages.code.resolve('overview page'));
    expect(screen.getByText('overview page')).toBeInTheDocument();
  });
});
