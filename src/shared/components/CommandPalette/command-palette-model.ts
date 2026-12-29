import type { AppIcon } from '@/shared/icons/index.ts';

/** One row of the command menu. */
export interface CommandRow {
  /** cmdk's value — unique across the menu; the active row follows it. */
  value: string;
  label: string;
  /** The muted text at the row's inline end ("Leads", "#3508 · •••• 3212"). */
  sub?: string;
  icon: AppIcon;
  onSelect: () => void;
  testId?: string;
  /** Extra terms the query matches — locale-independent, unlike the label. */
  keywords?: readonly string[];
  destructive?: boolean;
  /** The icon points along the reading direction (Log out's chevron): mirrored under RTL. */
  mirrored?: boolean;
}

/** One headed group of rows. */
export interface CommandRowGroup {
  id: string;
  heading: string;
  rows: CommandRow[];
}

/**
 * Whether a row answers the query the way the design's menu matches (H:4601–
 * 4602): its label or one of its keywords contains it, in any case. An empty
 * query matches every row. cmdk's own fuzzy filter is off — the groups keep
 * the design's order and caps.
 */
export function matchesCommandQuery(
  label: string,
  keywords: readonly string[] | undefined,
  query: string,
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return (
    label.toLowerCase().includes(needle) ||
    (keywords ?? []).some((keyword) => keyword.toLowerCase().includes(needle))
  );
}

/** Starts the cmdk value of every row the people search answered with. */
const PERSON_ROW_PREFIX = 'person:';

/** The cmdk value of a person the search found. */
export function personRowValue(contactId: string): string {
  return `${PERSON_ROW_PREFIX}${contactId}`;
}

/** Whether a row is a person the search found — any other row is the menu's own. */
export function isPersonRow(value: string): boolean {
  return value.startsWith(PERSON_ROW_PREFIX);
}
