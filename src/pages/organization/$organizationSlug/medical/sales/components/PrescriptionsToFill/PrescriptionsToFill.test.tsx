import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

vi.mock('../../../shared/medical-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listPrescriptionsToFill: vi.fn(),
}));

import type { ViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import {
  prescriptionToFill,
  TEST_PRESCRIPTION_ID,
} from '@/tests/utils/medical-doubles.ts';

import {
  renderMedicalDrawer,
  resetMedicalRoutes,
} from '../../../__tests__/integration/medical-test-router.tsx';
import { listPrescriptionsToFill } from '../../../shared/medical-api.ts';
import type { PrescriptionToFill } from '../../../shared/medical-contracts.ts';
import { PrescriptionsToFill } from './PrescriptionsToFill.tsx';

const viewport = vi.hoisted(() => ({ tier: 'desktop' as ViewportTier }));
vi.mock('@/shared/hooks/useViewportTier/index.ts', () => ({
  useViewportTier: () => viewport.tier,
  readViewportTier: () => viewport.tier,
}));

const TRIGGER = 'medical-sales-view-action-prescriptions';
const setup = () =>
  userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });

/** One page as the API answers it: these rows, the next cursor, every match counted. */
const pageOf = (
  rows: PrescriptionToFill[],
  total: number | null = rows.length,
  next: string | null = null,
) => ({ rows, next, total });

beforeEach(() => {
  signInTestMember();
  vi.mocked(listPrescriptionsToFill).mockResolvedValue(
    pageOf([
      prescriptionToFill({
        medicines: ['Azelaic gel 15g', 'Tretinoin 0.025% cream 20 g'],
      }),
      prescriptionToFill({
        id: 'rx_rx5700000000000000000',
        seq: 57,
        patientName: 'Harsh Trivedi',
        date: '2026-10-08',
      }),
    ]),
  );
});

/** 23 waiting, the newest (Rx #123) first, as two pages of 20 and 3. */
const WAITING = Array.from({ length: 23 }, (_, index) =>
  prescriptionToFill({
    id: `rx_wait${String(index).padStart(14, '0')}`,
    seq: 123 - index,
    patientName: index === 22 ? 'Oldest Patel' : `Patient ${123 - index}`,
  }),
);

/** The server's answer to each read: the search, then the pages after the first. */
function answerWaiting() {
  vi.mocked(listPrescriptionsToFill).mockImplementation(async ({ q, after } = {}) => {
    if (q) {
      const found = WAITING.filter((rx) => rx.patientName.includes(q));
      return pageOf(found);
    }
    if (after === 'page_two') return pageOf(WAITING.slice(20), 23);
    return pageOf(WAITING.slice(0, 20), 23, 'page_two');
  });
}
afterEach(() => {
  resetMedicalRoutes();
  vi.mocked(listPrescriptionsToFill).mockReset();
});

describe('PrescriptionsToFill (medical.md:417–431)', () => {
  it('lists the unfilled prescriptions, newest first, and hands back the one picked', async () => {
    const user = setup();
    const onPick = vi.fn();
    const { container } = renderMedicalDrawer(<PrescriptionsToFill onPick={onPick} />);
    const trigger = await screen.findByTestId(TRIGGER);
    expect(trigger).toHaveAccessibleName('Prescriptions to fill · 2');
    expect(await axe(container)).toHaveNoViolations();

    await user.click(trigger);
    const panel = await screen.findByTestId('prescriptions-to-fill-panel');
    const [newest, older] = within(panel).getAllByRole('option');
    expect(newest).toHaveTextContent('Priya Shah');
    expect(newest).toHaveTextContent(
      /Rx #58 · .+ · Azelaic gel 15g, Tretinoin 0\.025% cream 20 g/,
    );
    expect(older).toHaveTextContent('Harsh Trivedi');
    if (!newest) throw new Error('expected a prescription');
    await user.click(newest);
    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ id: TEST_PRESCRIPTION_ID, seq: 58 }),
    );
  });

  it('counts every one waiting, and scrolls on to the oldest past the first page (bug 211)', async () => {
    answerWaiting();
    const user = setup();
    renderMedicalDrawer(<PrescriptionsToFill onPick={vi.fn()} />);
    const trigger = await screen.findByTestId(TRIGGER);
    expect(trigger).toHaveAccessibleName('Prescriptions to fill · 23');

    await user.click(trigger);
    const panel = await screen.findByTestId('prescriptions-to-fill-panel');
    await waitFor(() => expect(within(panel).getAllByRole('option')).toHaveLength(20));
    // The search row counts them too — a phone's button is its icon alone.
    expect(within(panel).getByRole('combobox')).toHaveAttribute(
      'placeholder',
      '23 waiting · search name, mobile or Rx',
    );
    expect(within(panel).getAllByRole('option')[0]).toHaveTextContent('Patient 123');
    const scroller = panel.querySelector<HTMLElement>('[data-picker-scroll]');
    if (!scroller) throw new Error('no scroller');
    fireEvent.scroll(scroller);
    await waitFor(() => expect(within(panel).getAllByRole('option')).toHaveLength(23));
    expect(within(panel).getAllByRole('option').at(-1)).toHaveTextContent('Oldest Patel');
    expect(listPrescriptionsToFill).toHaveBeenCalledWith({ q: '', after: 'page_two' });
  });

  it('an older server with no count: the first page reads as "20+", never as all (bug 211)', async () => {
    vi.mocked(listPrescriptionsToFill).mockResolvedValue(
      pageOf(WAITING.slice(0, 20), null, 'page_two'),
    );
    renderMedicalDrawer(<PrescriptionsToFill onPick={vi.fn()} />);
    expect(await screen.findByTestId(TRIGGER)).toHaveAccessibleName(
      'Prescriptions to fill · 20+',
    );
  });

  it('an older server with no count and no more pages: the rows are all of them (bug 211)', async () => {
    vi.mocked(listPrescriptionsToFill).mockResolvedValue(
      pageOf(WAITING.slice(0, 3), null),
    );
    renderMedicalDrawer(<PrescriptionsToFill onPick={vi.fn()} />);
    expect(await screen.findByTestId(TRIGGER)).toHaveAccessibleName(
      'Prescriptions to fill · 3',
    );
  });

  it('finds a patient by name on the server, beyond the rows loaded (bug 211)', async () => {
    answerWaiting();
    const user = setup();
    const onPick = vi.fn();
    renderMedicalDrawer(<PrescriptionsToFill onPick={onPick} />);
    await user.click(await screen.findByTestId(TRIGGER));
    const panel = await screen.findByTestId('prescriptions-to-fill-panel');
    await waitFor(() => expect(within(panel).getAllByRole('option')).toHaveLength(20));

    await user.type(within(panel).getByRole('combobox'), 'Oldest');
    await waitFor(() =>
      expect(listPrescriptionsToFill).toHaveBeenCalledWith({
        q: 'Oldest',
        after: undefined,
      }),
    );
    await waitFor(() => expect(within(panel).getAllByRole('option')).toHaveLength(1));
    const [found] = within(panel).getAllByRole('option');
    expect(found).toHaveTextContent('Oldest Patel');
    if (!found) throw new Error('expected the match');
    await user.click(found);
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ seq: 101 }));
  });

  it('hides while every prescription is filled', async () => {
    vi.mocked(listPrescriptionsToFill).mockResolvedValue(pageOf([]));
    renderMedicalDrawer(<PrescriptionsToFill onPick={vi.fn()} />);
    await waitFor(() => expect(listPrescriptionsToFill).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByTestId(TRIGGER)).not.toBeInTheDocument());
  });
});
