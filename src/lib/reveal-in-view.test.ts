import { describe, expect, it, vi } from 'vitest';

import { revealInView } from './reveal-in-view.ts';

describe('revealInView', () => {
  it('scrolls the element onto the visible part, moving nothing it need not', () => {
    const element = document.createElement('p');
    element.scrollIntoView = vi.fn();
    revealInView(element);
    expect(element.scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' });
  });

  it('leaves a missing element alone', () => {
    expect(() => revealInView(null)).not.toThrow();
  });
});
