import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpError } from '@/shared/errors/HttpError.ts';

import {
  ATTACH_ATTEMPTS,
  attachRecordFile,
  withPickedKey,
} from './attach-record-file.ts';

interface FiledRecord {
  keys: string[];
  updatedAt: string;
}

const conflict = (reason: string) =>
  new HttpError('HTTP 409', 409, '/x', 'PATCH', { error: { reason } });

/** The record on the server: a write on an older version than the stored one is a 409. */
let stored: FiledRecord;
let version: number;
const read = vi.fn(async () => ({ ...stored }));
const write = vi.fn(
  async (change: { record: FiledRecord; keys: string[]; idempotencyKey: string }) => {
    if (change.record.updatedAt !== stored.updatedAt) throw conflict('record_changed');
    save(change.keys);
    return stored;
  },
);

function save(keys: string[]) {
  version += 1;
  stored = { keys, updatedAt: `v${version}` };
}

const attach = (fileKey: string, pickedOrder?: readonly string[]) =>
  attachRecordFile({
    recordId: 'rec_a',
    keyPrefix: 'report-file',
    fileKey,
    pickedOrder,
    read,
    keysOf: (record) => record.keys,
    write,
  });

const sentKeys = () => write.mock.calls.map(([change]) => change.idempotencyKey);

beforeEach(() => {
  version = 0;
  save([]);
  read.mockClear();
  write.mockClear();
});

describe('withPickedKey', () => {
  const PICKED = ['a', 'b', 'c', 'd'];

  it.each([
    ['the first of the batch', [], 'c', ['c']],
    ['before a later file', ['c'], 'a', ['a', 'c']],
    ['between its neighbours', ['a', 'd'], 'c', ['a', 'c', 'd']],
    ['after what the record had', ['old', 'b'], 'a', ['old', 'a', 'b']],
    ['before what somebody added since', ['a', 'theirs'], 'b', ['a', 'b', 'theirs']],
    ['a key already there, once', ['b', 'a'], 'a', ['b', 'a']],
  ])('places %s', (_case, keys, key, expected) => {
    expect(withPickedKey(keys, key, PICKED)).toEqual(expected);
  });

  it('adds a file picked alone last', () => {
    expect(withPickedKey(['old'], 'new')).toEqual(['old', 'new']);
  });
});

describe('attachRecordFile', () => {
  it('runs one record’s adds in turn, so files landing together are all kept in order', async () => {
    await Promise.all([
      attach('b', ['b']),
      attach('d', ['b', 'd']),
      attach('a', ['a', 'b', 'd']),
      attach('c', ['a', 'b', 'c', 'd']),
    ]);
    expect(stored.keys).toEqual(['a', 'b', 'c', 'd']);
  });

  it('adds a key once however often it is confirmed', async () => {
    await Promise.all([attach('a'), attach('a')]);
    expect(stored.keys).toEqual(['a']);
    expect(write).toHaveBeenCalledOnce();
  });

  it('reads and writes again, under another key, when somebody saved the record in between', async () => {
    save(['b']);
    read.mockImplementationOnce(async () => {
      const before = stored;
      save(['theirs', 'b']);
      return before;
    });

    await attach('a', ['a', 'b']);

    expect(stored.keys).toEqual(['theirs', 'a', 'b']);
    expect(sentKeys()).toEqual(['report-file:rec_a:a:v2', 'report-file:rec_a:a:v3']);
  });

  it('gives up after a few tries on a record that keeps changing', async () => {
    write.mockImplementation(async () => {
      save([...stored.keys]);
      throw conflict('record_changed');
    });
    await expect(attach('a')).rejects.toMatchObject({ status: 409 });
    expect(write).toHaveBeenCalledTimes(ATTACH_ATTEMPTS);
    expect(new Set(sentKeys()).size).toBe(ATTACH_ATTEMPTS);
    write.mockReset();
  });

  it('does not try again on another refusal, and the next file still goes', async () => {
    write.mockRejectedValueOnce(conflict('day_closed'));
    write.mockResolvedValueOnce({ keys: ['b'], updatedAt: 'v9' });
    const refused = attach('a');
    const next = attach('b');
    await expect(refused).rejects.toMatchObject({ status: 409 });
    await expect(next).resolves.toMatchObject({ keys: ['b'] });
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('resends the same list under the same key', async () => {
    write.mockRejectedValueOnce(new Error('offline'));
    write.mockResolvedValueOnce({ keys: ['a'], updatedAt: 'v2' });
    await expect(attach('a')).rejects.toThrow('offline');
    await attach('a');
    expect(sentKeys()).toEqual(['report-file:rec_a:a:v1', 'report-file:rec_a:a:v1']);
  });
});
