import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { withoutBidiMarks } from '@/tests/utils/bidi-marks.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

import { type PastExpiryLine, usePastExpiryQuestion } from './usePastExpiryQuestion.tsx';

/** A form whose save asks first: "sent" when nothing had to be asked. */
function Harness({ lines, go }: { lines: PastExpiryLine[]; go: () => void }) {
  const { ask, question } = usePastExpiryQuestion();
  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (!ask(lines, go)) go();
        }}
      >
        Save
      </button>
      {question}
    </>
  );
}

const PAST = [
  { name: 'Epriva Tab', expiry: '06/20' },
  { name: 'Azelan', expiry: '01/21' },
];

describe('usePastExpiryQuestion (bug 87)', () => {
  it('asks nothing when no month is past', async () => {
    const user = userEvent.setup();
    const go = vi.fn();
    renderWithProviders(<Harness lines={[]} go={go} />);
    await user.click(await screen.findByText('Save'));
    expect(go).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('past-expiry-confirm')).not.toBeInTheDocument();
  });

  it('names each medicine and month; "Change it" sends nothing, a yes is asked for once', async () => {
    const user = userEvent.setup();
    const go = vi.fn();
    renderWithProviders(<Harness lines={PAST} go={go} />);
    const save = await screen.findByText('Save');
    await user.click(save);
    const question = await screen.findByTestId('past-expiry-confirm');
    const words = withoutBidiMarks(question.textContent);
    expect(words).toContain('Epriva Tab · expires 06/20');
    expect(words).toContain('Azelan · expires 01/21');
    // Read out as the question opens, not only shown.
    expect(question).toHaveAccessibleDescription(/Epriva Tab.*Azelan/);
    await user.click(screen.getByTestId('past-expiry-change'));
    expect(go).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.queryByTestId('past-expiry-confirm')).not.toBeInTheDocument(),
    );

    await user.click(save);
    await user.click(await screen.findByTestId('past-expiry-save'));
    expect(go).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.queryByTestId('past-expiry-confirm')).not.toBeInTheDocument(),
    );
    await user.click(save);
    expect(go).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('past-expiry-confirm')).not.toBeInTheDocument();
  });
});
