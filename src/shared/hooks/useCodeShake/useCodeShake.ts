import { useEffect, useRef, useState } from 'react';

/** Duration of the wrong-code shake; matches the `animate-otp-shake` keyframes. */
const CODE_SHAKE_MS = 450;

/**
 * The wrong-code shake of a code entry (emailed code, second factor), replay-safe. The timer
 * id is held so a rapid second failure can
 * restart the animation instead of being swallowed by the first timer, and so
 * it can be released on unmount — previously a bare `window.setTimeout` fired
 * `setCodeShake` on an unmounted component when the user left inside the
 * 450ms window (LOGIN-8).
 *
 * The frame that re-adds the class is owned too: releasing only the timer let
 * a frame still pending at unmount run afterwards and start a timer nobody
 * owned.
 */
export function useCodeShake() {
  const [codeShake, setCodeShake] = useState(false);
  const codeShakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const codeShakeFrameRef = useRef<number | null>(null);

  const startCodeShake = () => {
    if (codeShakeFrameRef.current !== null)
      cancelAnimationFrame(codeShakeFrameRef.current);
    if (codeShakeTimerRef.current) clearTimeout(codeShakeTimerRef.current);
    setCodeShake(false);
    // Next frame, so the class is genuinely removed and re-added — otherwise a
    // second failure re-sets an already-true flag and the animation never replays.
    codeShakeFrameRef.current = requestAnimationFrame(() => {
      codeShakeFrameRef.current = null;
      setCodeShake(true);
      codeShakeTimerRef.current = setTimeout(() => {
        codeShakeTimerRef.current = null;
        setCodeShake(false);
      }, CODE_SHAKE_MS);
    });
  };

  useEffect(
    () => () => {
      if (codeShakeFrameRef.current !== null) {
        cancelAnimationFrame(codeShakeFrameRef.current);
        codeShakeFrameRef.current = null;
      }
      if (codeShakeTimerRef.current) {
        clearTimeout(codeShakeTimerRef.current);
        codeShakeTimerRef.current = null;
      }
    },
    [],
  );

  return { codeShake, startCodeShake };
}
