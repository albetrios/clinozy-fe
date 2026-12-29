import { isRecordChanged } from '@/shared/errors/HttpError.ts';

/*
 * One way to add an uploaded file to a record that keeps its files as a list of storage keys —
 * a report's and a review's `file_keys`, a payment's `attachment_keys`. The API takes the whole
 * list, so each add reads the record, places the key and writes the list back.
 */

/** How often a file is read and written again when somebody else saved the record in between. */
export const ATTACH_ATTEMPTS = 4;

/** One file to add to one record. */
export interface RecordFileAttach<TRecord extends { updatedAt: string }> {
  /** The record's public id — its adds run one after another. */
  recordId: string;
  /** Starts the write's idempotency key ("report-file"). */
  keyPrefix: string;
  /** The storage key the upload tray confirmed. */
  fileKey: string;
  /** The keys of the files picked together, in the order they were picked, as far as known. */
  pickedOrder?: readonly string[];
  read: () => Promise<TRecord>;
  keysOf: (record: TRecord) => readonly string[];
  /** Save the whole list, stale-checked against the `record` it was built on. */
  write: (change: {
    record: TRecord;
    keys: string[];
    idempotencyKey: string;
  }) => Promise<TRecord>;
}

/** Each record's adds in flight, run one after another. */
const attaching = new Map<string, Promise<unknown>>();

/**
 * `keys` with `key` at its picked place: right after the nearest file picked before it, else right
 * before the nearest one picked after it, else last. Every other key keeps its place.
 */
export function withPickedKey(
  keys: readonly string[],
  key: string,
  pickedOrder: readonly string[] = [],
): string[] {
  if (keys.includes(key)) return [...keys];
  const place = pickedOrder.indexOf(key);
  // Nearest first.
  const before = place < 0 ? [] : pickedOrder.slice(0, place).reverse();
  const after = place < 0 ? [] : pickedOrder.slice(place + 1);
  const previous = before.find((other) => keys.includes(other));
  const next = after.find((other) => keys.includes(other));
  let index = keys.length;
  if (previous !== undefined) index = keys.indexOf(previous) + 1;
  else if (next !== undefined) index = keys.indexOf(next);
  return [...keys.slice(0, index), key, ...keys.slice(index)];
}

/**
 * Add an uploaded file to a record at its picked place. A key already there is not added twice (the
 * tray's Retry). Adds to one record run in turn, so two files landing together never overwrite each
 * other; when somebody else saved the record in between (`409 record_changed`) it is read and
 * written again, up to {@link ATTACH_ATTEMPTS} times. The idempotency key names the version the
 * list was built on: a resend of the same list keeps it, another list gets its own.
 */
export function attachRecordFile<TRecord extends { updatedAt: string }>({
  recordId,
  keyPrefix,
  fileKey,
  pickedOrder,
  read,
  keysOf,
  write,
}: RecordFileAttach<TRecord>): Promise<TRecord> {
  const attach = async (attempt: number): Promise<TRecord> => {
    const record = await read();
    const keys = keysOf(record);
    if (keys.includes(fileKey)) return record;
    try {
      return await write({
        record,
        keys: withPickedKey(keys, fileKey, pickedOrder),
        idempotencyKey: `${keyPrefix}:${recordId}:${fileKey}:${record.updatedAt}`,
      });
    } catch (error) {
      if (attempt >= ATTACH_ATTEMPTS || !isRecordChanged(error)) throw error;
      return attach(attempt + 1);
    }
  };
  const previous = attaching.get(recordId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(() => attach(1));
  attaching.set(recordId, next);
  void next
    .catch(() => undefined)
    .finally(() => {
      if (attaching.get(recordId) === next) attaching.delete(recordId);
    });
  return next;
}
