import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { clearDrafts, giveBackDraft, useKeptDraft } from './index.ts';

afterEach(() => clearDrafts());

describe('useKeptDraft', () => {
  it('keeps a box’s text past the box, each key its own', () => {
    const box = renderHook(({ key }) => useKeptDraft(key), {
      initialProps: { key: 'note:a' },
    });
    act(() => box.result.current[1]('Mother has thyroid'));
    expect(box.result.current[0]).toBe('Mother has thyroid');
    box.rerender({ key: 'note:b' });
    expect(box.result.current[0]).toBe('');
    box.unmount();
    expect(renderHook(() => useKeptDraft('note:a')).result.current[0]).toBe(
      'Mother has thyroid',
    );
  });

  it('shows text given back from outside at once', () => {
    const { result } = renderHook(() => useKeptDraft('note:a'));
    act(() => giveBackDraft('note:a', 'acne'));
    expect(result.current[0]).toBe('acne');
  });
});
