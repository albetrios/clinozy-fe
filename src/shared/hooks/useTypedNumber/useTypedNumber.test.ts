import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useTypedNumber } from './useTypedNumber.ts';

const field = (value: string) =>
  renderHook((props) => useTypedNumber({ decimals: 2, ...props }), {
    initialProps: { value },
  });

describe('useTypedNumber', () => {
  it('remembers the word typed into an empty box, so its point is no decimal point', () => {
    const { result } = field('');
    let box = '';
    for (const key of 'Rs.500') {
      act(() => {
        const read = result.current.read(box + key, box);
        box = read.kind === 'figure' ? read.text : read.typed;
      });
    }
    expect(box).toBe('500');
  });

  it('gives back the value from before the typing began', () => {
    const { result, rerender } = field('10');
    act(() => result.current.enter('10'));
    rerender({ value: '7' });
    act(() => void result.current.read('12345678901', '7'));
    expect(result.current.before()).toBe('10');

    rerender({ value: '10' });
    expect(result.current.refused).toBe('12345678901');
    expect(result.current.message).toBe('Too long · up to 10 digits before the point');
  });

  it('holds what is still being typed at once, and says it when the box is left', () => {
    const { result } = field('12');
    act(() => void result.current.read('12+', '12'));
    expect(result.current.reason).toBe('Enter a number');
    expect(result.current.message).toBeUndefined();
    act(() => result.current.leave());
    expect(result.current.message).toBe('Enter a number');
  });

  it('lapses once the form moves on, or the control sets a value itself', () => {
    const { result, rerender } = field('5');
    act(() => void result.current.read('1.5.5', '5'));
    expect(result.current.refused).toBe('1.5.5');
    rerender({ value: '20' });
    expect(result.current.refused).toBeNull();
    rerender({ value: '5' });
    act(() => result.current.accept());
    expect(result.current.refused).toBeNull();
  });
});
