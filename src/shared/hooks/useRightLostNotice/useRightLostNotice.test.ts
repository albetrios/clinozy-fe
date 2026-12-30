import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useRightLostNotice } from './useRightLostNotice.ts';

const { notifyMock } = vi.hoisted(() => ({ notifyMock: { warning: vi.fn() } }));
vi.mock('@/shared/notify/index.ts', () => ({ notify: notifyMock }));

const render = (held: boolean | undefined) =>
  renderHook((props) => useRightLostNotice(props.held, 'Your role changed'), {
    initialProps: { held },
  });

beforeEach(() => notifyMock.warning.mockReset());

describe('useRightLostNotice (bug 45)', () => {
  it('says once that a held right is gone', () => {
    const { rerender } = render(true);
    rerender({ held: undefined });
    expect(notifyMock.warning).not.toHaveBeenCalled();
    rerender({ held: false });
    rerender({ held: false });
    expect(notifyMock.warning).toHaveBeenCalledExactlyOnceWith('Your role changed');
  });

  it('says nothing to a member who never held it, or who is given it', () => {
    const { rerender } = render(false);
    rerender({ held: true });
    expect(notifyMock.warning).not.toHaveBeenCalled();
  });
});
