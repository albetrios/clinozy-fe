import type { Branch } from '@/shared/api/app/app-schema.ts';

/**
 * The header's branch choice as the rooms filter by it: its open branches only — a branch closed
 * since it was picked leaves the choice — and empty, "every branch", when that is every open
 * branch or none, as the picker then says "All branches" (or is gone, with one branch open).
 */
export function openBranchFilter(
  branches: readonly Pick<Branch, 'id'>[],
  branchFilter: readonly string[],
): string[] {
  const open = new Set(branches.map((branch) => branch.id));
  const shown = branchFilter.filter((id) => open.has(id));
  return shown.length === open.size ? [] : shown;
}

/**
 * The branches a room's own Branch filter picks, from an old link or a saved view: only those it
 * can still offer. One that has closed since would empty the list, with nothing left to clear it;
 * `undefined`, no filter, when none is left. While the open branches are not known, as picked.
 */
export function openBranchPicks(
  openBranchIds: readonly string[],
  picked: readonly string[] | undefined,
): string[] | undefined {
  if (!picked || openBranchIds.length === 0) return picked && [...picked];
  const shown = picked.filter((id) => openBranchIds.includes(id));
  return shown.length > 0 ? shown : undefined;
}

/**
 * The branch a new record files under — a patient's home branch
 * (`patients.md:49`), a booking's branch (`S:331`): the header's branch when
 * it shows exactly one open branch, else the main branch; `null` while the
 * branches have not loaded.
 */
export function defaultBranchId(
  branches: readonly Pick<Branch, 'id' | 'isMain'>[],
  branchFilter: readonly string[],
): string | null {
  const open = new Set(branches.map((branch) => branch.id));
  const shown = branchFilter.filter((id) => open.has(id));
  if (shown.length === 1) return shown[0] ?? null;
  return branches.find((branch) => branch.isMain)?.id ?? branches[0]?.id ?? null;
}
