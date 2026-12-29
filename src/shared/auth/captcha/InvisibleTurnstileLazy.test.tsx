import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { InvisibleTurnstileLazy } from './InvisibleTurnstileLazy.tsx';
import {
  hasTurnstileFailed,
  requestTurnstileReset,
  setTurnstileFailed,
  setTurnstileResetHandler,
} from './turnstile-token-store.ts';

const chunk = vi.hoisted(() => ({ missing: false }));
vi.mock('./InvisibleTurnstile.tsx', () => ({
  get InvisibleTurnstile() {
    if (chunk.missing) throw new Error('Failed to fetch dynamically imported module');
    return () => <div data-testid="widget" />;
  },
}));

describe('InvisibleTurnstileLazy', () => {
  afterEach(() => {
    cleanup();
    chunk.missing = false;
    setTurnstileResetHandler(undefined);
    setTurnstileFailed(false);
  });

  it('draws nothing at first, then the widget', async () => {
    const { container } = render(<InvisibleTurnstileLazy />);
    expect(container).toBeEmptyDOMElement();
    expect(await screen.findByTestId('widget')).toBeInTheDocument();
    expect(hasTurnstileFailed()).toBe(false);
  });

  it('counts as a failed check when its own file cannot load, and a new try fetches it', async () => {
    chunk.missing = true;
    render(<InvisibleTurnstileLazy />);
    await waitFor(() => expect(hasTurnstileFailed()).toBe(true));
    expect(screen.queryByTestId('widget')).not.toBeInTheDocument();

    chunk.missing = false;
    act(() => {
      requestTurnstileReset();
    });
    expect(await screen.findByTestId('widget')).toBeInTheDocument();
    expect(hasTurnstileFailed()).toBe(false);
  });
});
