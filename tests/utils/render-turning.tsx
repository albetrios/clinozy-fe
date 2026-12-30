import { act } from '@testing-library/react';
import { type ReactNode, useState } from 'react';

import { renderWithProviders } from './renderWithProviders.tsx';

/**
 * A surface that stays mounted while what it is about changes — a drawer whose URL moves from one
 * patient to the next: `draw` renders each `subject`, and `turnTo` moves it to another.
 */
export function renderTurning<TSubject>(
  first: TSubject,
  draw: (subject: TSubject) => ReactNode,
) {
  const turn: { to?: (subject: TSubject) => void } = {};
  function Turning() {
    const [subject, setSubject] = useState({ now: first });
    turn.to = (next) => setSubject({ now: next });
    return draw(subject.now);
  }
  const view = renderWithProviders(<Turning />);
  return { ...view, turnTo: (next: TSubject) => act(() => turn.to?.(next)) };
}
