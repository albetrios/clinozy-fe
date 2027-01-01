import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';

import { APP_TIME_ZONE, setAppTimeZone } from '@/shared/api/app/app-time-zone.ts';
import { pickerTestIds } from '@/shared/components/Picker/index.ts';
import { useLocaleStore } from '@/shared/store/useLocaleStore/index.ts';
import { renderWithQueryClient } from '@/tests/utils/renderWithProviders.tsx';

import { DateTimePrefsCard } from './DateTimePrefsCard.tsx';

const FORMAT_LOCALE = pickerTestIds('format-locale-select');
const TIME_ZONE = pickerTestIds('time-zone-select');

describe('DateTimePrefsCard', () => {
  beforeEach(() => {
    useLocaleStore.setState({
      formatLocale: 'en-US',
      dateFormat: 'auto',
      hourCycle: 'auto',
      timeZone: 'auto',
    });
  });
  afterEach(() => {
    act(() => {
      setAppTimeZone(APP_TIME_ZONE);
    });
  });

  it("previews times in the clinic's own Timezone when no zone is picked, and follows a change", () => {
    // The sample instant, 14:30 UTC, is 18:30 in Dubai and 20:00 in India.
    setAppTimeZone('Asia/Dubai');
    renderWithQueryClient(<DateTimePrefsCard />);
    expect(screen.getByText(/Time only: .*6:30/u)).toBeInTheDocument();
    act(() => {
      setAppTimeZone(APP_TIME_ZONE);
    });
    expect(screen.getByText(/Time only: .*8:00/u)).toBeInTheDocument();
  });

  it('renders regional locale, timezone, and format controls', async () => {
    const { container } = renderWithQueryClient(<DateTimePrefsCard />);
    expect(screen.getByTestId('date-time-prefs')).toBeInTheDocument();
    expect(screen.getByTestId(FORMAT_LOCALE.trigger)).toBeInTheDocument();
    expect(screen.getByTestId(TIME_ZONE.trigger)).toBeInTheDocument();
    expect(screen.getByTestId('date-format-auto')).toBeInTheDocument();
    expect(screen.getByTestId('hour-cycle-h12')).toBeInTheDocument();
    expect(screen.getByTestId('locale-preview-timezone')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('updates date format and hour cycle from the pills', async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<DateTimePrefsCard />);
    await user.click(screen.getByTestId('date-format-short'));
    expect(useLocaleStore.getState().dateFormat).toBe('short');
    await user.click(screen.getByTestId('hour-cycle-h23'));
    expect(useLocaleStore.getState().hourCycle).toBe('h23');
  });

  it('offers only formats that change something, and shows ISO as year-month-day', async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<DateTimePrefsCard />);
    const offered = screen
      .getAllByTestId(/^date-format-/)
      .map((chip) => chip.dataset.testid?.replace('date-format-', ''));
    expect(offered).toEqual(['auto', 'short', 'medium', 'long', 'date', 'iso']);
    await user.click(screen.getByTestId('date-format-iso'));
    expect(screen.getByText(/2026-06-25/)).toBeInTheDocument();
    // Its own direction inside the sentence: never 25-06-2026 on an Arabic page.
    expect(screen.getByText(/\u20682026-06-25[^\u2069]*\u2069/)).toBeInTheDocument();
  });

  it('offers one of two formats that read the same in a region, and keeps a chosen one', () => {
    useLocaleStore.setState({ formatLocale: 'zh-CN' });
    const { unmount } = renderWithQueryClient(<DateTimePrefsCard />);
    expect(screen.getByTestId('date-format-medium')).toBeInTheDocument();
    expect(screen.queryByTestId('date-format-long')).toBeNull();
    unmount();
    useLocaleStore.setState({ dateFormat: 'long' });
    renderWithQueryClient(<DateTimePrefsCard />);
    expect(screen.getByTestId('date-format-long')).toBeInTheDocument();
  });

  it('updates format locale and timezone from the pickers', async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<DateTimePrefsCard />);

    await user.click(screen.getByTestId(FORMAT_LOCALE.trigger));
    await user.click(await screen.findByTestId(FORMAT_LOCALE.option('ja-JP')));
    expect(useLocaleStore.getState().formatLocale).toBe('ja-JP');

    await user.click(screen.getByTestId(TIME_ZONE.trigger));
    await user.click(await screen.findByTestId(TIME_ZONE.option('UTC')));
    expect(useLocaleStore.getState().timeZone).toBe('UTC');
  });

  it('opens a picker from the keyboard (↓) and searches its long list', async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<DateTimePrefsCard />);
    screen.getByTestId(TIME_ZONE.trigger).focus();
    await user.keyboard('{ArrowDown}');
    // More than seven zones: the list carries the search row.
    expect(await screen.findByTestId(TIME_ZONE.search)).toBeInTheDocument();
  });
});
