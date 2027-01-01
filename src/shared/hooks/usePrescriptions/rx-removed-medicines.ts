/**
 * The one way a removed store medicine is found (bug 97), for the prescription drawer and Copy
 * prescription: the store's read (`storeIds` — the ids of a whole read, null while it is read,
 * unread, not the member's to read or cut short) names the suspects — the store medicines the
 * lines name that it lacks, once each, less the ones in `skip` (already asked) — and only the
 * server's answer for each (`findRemoved`, {@link useFindRemovedRxMedicines}) says which are
 * gone: a read can be older than the lines (a medicine added since). `asked` is known at once,
 * before the answer, so a caller can mark them; nothing is asked while `storeIds` is null.
 */
export function askRemovedRxMedicines({
  lines,
  storeIds,
  skip,
  findRemoved,
}: {
  lines: readonly { medicineId?: string | null | undefined }[];
  storeIds: ReadonlySet<string> | null;
  skip?: ReadonlySet<string>;
  findRemoved: (ids: readonly string[]) => Promise<ReadonlySet<string>>;
}): { asked: readonly string[]; removed: Promise<ReadonlySet<string>> } {
  const suspects = storeIds
    ? lines.flatMap(({ medicineId }) =>
        medicineId && !storeIds.has(medicineId) && !skip?.has(medicineId)
          ? [medicineId]
          : [],
      )
    : [];
  const asked = [...new Set(suspects)];
  return {
    asked,
    removed: asked.length === 0 ? Promise.resolve(new Set()) : findRemoved(asked),
  };
}
