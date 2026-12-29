import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useTypedNumber } from './useTypedNumber.ts';

const restore = vi.fn<(value: string) => void>();
const field = (value: string) =>
  renderHook((props) => useTypedNumber({ decimals: 2, restore, ...props }), {
    initialProps: { value },
  });

beforeEach(() => restore.mockClear());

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
    expect(restore).toHaveBeenCalledExactlyOnceWith('10');
    expect(result.current.refused).toBe('12345678901');
    expect(result.current.message).toBe('Too long · up to 10 digits before the point');
  });

  it('holds what is still being typed, and on leaving says it and gives the first value back', () => {
    const { result, rerender } = field('700');
    act(() => result.current.enter('700'));
    act(() => void result.current.read('1', '700'));
    rerender({ value: '1' });
    act(() => void result.current.read('1,5', '1'));
    expect(result.current.reason).toBe('Enter a number');
    expect(result.current.message).toBeUndefined();
    expect(restore).not.toHaveBeenCalled();

    let refused = false;
    act(() => {
      refused = result.current.leave();
    });
    expect(refused).toBe(true);
    expect(restore).toHaveBeenCalledExactlyOnceWith('700');
    rerender({ value: '700' });
    expect(result.current.refused).toBe('1,5');
    expect(result.current.message).toBe('Enter a number');
  });

  it('keeps a refusal through a value that arrives late while the box is in use', () => {
    const { result, rerender } = field('4200');
    act(() => result.current.enter('4200'));
    act(() => void result.current.read('12,', '12'));
    rerender({ value: '12' });
    expect(result.current.refused).toBe('12,');
  });

  it('holds a save pressed before the first value is back (an invoice’s Final)', () => {
    const { result, rerender } = field('5000');
    act(() => result.current.enter('5000'));
    rerender({ value: '4500' });
    act(() => void result.current.read('4500+', '4500'));
    act(() => void result.current.leave());
    // The form was given 5000 back, and still shows the server's last answer.
    expect(result.current.reason).toBe('Enter a number');
    rerender({ value: '5000' });
    expect(result.current.refused).toBe('4500+');
    rerender({ value: '4800' });
    expect(result.current.refused).toBeNull();
    // Gone for good: coming back to the box does not bring it up again.
    rerender({ value: '5000' });
    act(() => result.current.enter('5000'));
    expect(result.current.refused).toBeNull();
  });

  it('lapses once the box is left and the form moves on, or the control sets a value', () => {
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
