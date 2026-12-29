import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  setTurnstileFailed,
  setTurnstileResetHandler,
  setTurnstileToken,
} from '@/shared/auth/captcha/turnstile-token-store.ts';

import { useCaptchaIntent } from './useCaptchaIntent.ts';

const { gateActive } = vi.hoisted(() => ({ gateActive: { value: true } }));
vi.mock('@/shared/auth/captcha/captcha-config.ts', () => ({
  isTurnstileCaptchaGateActive: () => gateActive.value,
}));

/**
 * The click carries the captcha wait so the button never has to be disabled.
 * These pin the two halves of that bargain: the action really is blocked until a
 * token exists, and the challenge really is anchored to the control that asked.
 */
describe('useCaptchaIntent', () => {
  const onRefused = vi.fn();

  beforeEach(() => {
    onRefused.mockReset();
    setTurnstileFailed(false);
    setTurnstileResetHandler(undefined);
    gateActive.value = true;
    setTurnstileToken(undefined);
  });

  afterEach(() => {
    setTurnstileToken(undefined);
    vi.useRealTimers();
  });

  it('proceeds at once when a token is already stored', async () => {
    setTurnstileToken('tok');
    const { result } = renderHook(() => useCaptchaIntent());

    await expect(result.current.ensureToken('email-send', onRefused)).resolves.toBe(true);
    expect(result.current.challengeFor).toBeNull();
  });

  it('proceeds at once, and shows nothing, when captcha is switched off', async () => {
    gateActive.value = false;
    const { result } = renderHook(() => useCaptchaIntent());

    await expect(result.current.ensureToken('email-send', onRefused)).resolves.toBe(true);
    expect(result.current.challengeFor).toBeNull();
  });

  // The point of the redesign: blocked, but blocked with the reason on screen.
  it('blocks the action and anchors the challenge to the control that asked', async () => {
    const { result } = renderHook(() => useCaptchaIntent());

    let settled: boolean | undefined;
    act(() => {
      void result.current.ensureToken('email-send', onRefused).then((value) => {
        settled = value;
      });
    });

    await waitFor(() => expect(result.current.challengeFor).toBe('email-send'));
    expect(settled).toBeUndefined();
  });

  it('completes the action when the challenge is solved, and clears the challenge', async () => {
    const { result } = renderHook(() => useCaptchaIntent());

    let settled: boolean | undefined;
    act(() => {
      void result.current.ensureToken('email-verify', onRefused).then((value) => {
        settled = value;
      });
    });
    await waitFor(() => expect(result.current.challengeFor).toBe('email-verify'));

    act(() => setTurnstileToken('solved'));

    await waitFor(() => expect(settled).toBe(true));
    expect(result.current.challengeFor).toBeNull();
  });

  it('gives up, and takes the challenge away, when it is never completed', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useCaptchaIntent());

    let settled: boolean | undefined;
    act(() => {
      void result.current.ensureToken('email-send', onRefused).then((value) => {
        settled = value;
      });
    });
    expect(result.current.challengeFor).toBe('email-send');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(130_000);
    });

    expect(settled).toBe(false);
    expect(result.current.challengeFor).toBeNull();
    expect(onRefused).toHaveBeenCalledWith(
      'The safety check was not finished. Press the button again.',
    );
  });

  // Two clicks race the same single-use token; the loser would clear the
  // challenge out from under the winner.
  it('refuses a second wait while one is open', async () => {
    const { result } = renderHook(() => useCaptchaIntent());

    act(() => {
      void result.current.ensureToken('email-send', onRefused);
    });
    await waitFor(() => expect(result.current.challengeFor).toBe('email-send'));

    await expect(result.current.ensureToken('email-verify', onRefused)).resolves.toBe(
      false,
    );
    expect(result.current.challengeFor).toBe('email-send');
  });

  // Bug 44: an ad blocker or a firewall stopped the check, and the button spun for two minutes.
  it('stops at once with a message when the check cannot load', async () => {
    const { result } = renderHook(() => useCaptchaIntent());
    let settled: Promise<boolean> | undefined;
    act(() => {
      settled = result.current.ensureToken('email-send', onRefused);
    });
    await act(async () => {
      setTurnstileFailed(true);
      await settled;
    });
    await expect(settled).resolves.toBe(false);
    expect(onRefused).toHaveBeenCalledWith(
      expect.stringMatching(/^The safety check could not load\./),
    );
    expect(result.current.challengeFor).toBeNull();
  });

  it('tries a failed check again on the next press, and goes on once it passes', async () => {
    const reset = vi.fn();
    setTurnstileResetHandler(reset);
    setTurnstileFailed(true);
    const { result } = renderHook(() => useCaptchaIntent());
    let settled: Promise<boolean> | undefined;
    act(() => {
      settled = result.current.ensureToken('email-send', onRefused);
    });
    expect(reset).toHaveBeenCalledTimes(1);
    await act(async () => {
      setTurnstileToken('solved');
      await settled;
    });
    await expect(settled).resolves.toBe(true);
    expect(onRefused).not.toHaveBeenCalled();
  });
});
