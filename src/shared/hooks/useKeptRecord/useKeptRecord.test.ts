import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { HttpError } from '@/shared/errors/HttpError.ts';

import { isReadRefused, useKeptRecord } from './useKeptRecord.ts';

interface Read {
  id: string | undefined;
  record: string | undefined;
  refused: boolean;
}

const render = () =>
  renderHook(({ id, record, refused }: Read) => useKeptRecord(id, record, refused), {
    initialProps: { id: 'one', record: 'first', refused: false } as Read,
  });

describe('useKeptRecord', () => {
  it('keeps the record while its read starts over, and takes the fresh one', () => {
    const { result, rerender } = render();
    rerender({ id: 'one', record: undefined, refused: false });
    expect(result.current).toBe('first');
    rerender({ id: 'one', record: 'fresh', refused: false });
    expect(result.current).toBe('fresh');
  });

  it('drops it when the server refuses it, for good', () => {
    const { result, rerender } = render();
    rerender({ id: 'one', record: undefined, refused: true });
    expect(result.current).toBeUndefined();
    rerender({ id: 'one', record: undefined, refused: false });
    expect(result.current).toBeUndefined();
  });

  it('never answers for another record, or once closed', () => {
    const { result, rerender } = render();
    rerender({ id: 'two', record: undefined, refused: false });
    expect(result.current).toBeUndefined();
    rerender({ id: 'one', record: undefined, refused: false });
    expect(result.current).toBeUndefined();
  });

  it('knows a refusal from a failure', () => {
    const answered = (status: number) => new HttpError('No', status, '/x', 'GET');
    expect([403, 404].map((status) => isReadRefused(answered(status)))).toEqual([
      true,
      true,
    ]);
    expect([429, 500].map((status) => isReadRefused(answered(status)))).toEqual([
      false,
      false,
    ]);
    expect(isReadRefused(new Error('offline'))).toBe(false);
  });
});
