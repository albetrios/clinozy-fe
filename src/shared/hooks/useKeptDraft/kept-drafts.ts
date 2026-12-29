import { holdUnfinishedWork } from '@/lib/unfinished-work.ts';

/**
 * Unsent text kept while the member moves around (KICKOFF §3.5 Drafts; H:5645,
 * `_patterns.md:157`): a chat's per person, a patient's half-typed note and clinical chips —
 * restored on return, in memory only, never across a reload. A module-level map read through
 * `useKeptDraft`, so a text given back from outside (a refused save) shows in the box at once.
 * An automatic app update waits while any of them holds words.
 */
const drafts = new Map<string, string>();
const listeners = new Set<() => void>();

/** Lets a waiting app update go; null while every kept text is blank. */
let releaseHold: (() => void) | null = null;

function draftsChanged(): void {
  if ([...drafts.values()].some((text) => text.trim() !== '')) {
    releaseHold ??= holdUnfinishedWork();
  } else {
    releaseHold?.();
    releaseHold = null;
  }
  for (const listener of [...listeners]) listener();
}

/** A box's unsent text ('' when there is none). */
export function readDraft(key: string): string {
  return drafts.get(key) ?? '';
}

/** Keep a box's unsent text; empty text forgets it. */
export function writeDraft(key: string, text: string): void {
  if (text) drafts.set(key, text);
  else drafts.delete(key);
  draftsChanged();
}

/**
 * Give text back to the box it was sent from — a save that was refused — before whatever was
 * typed there since, `separator` between them, so neither is lost.
 */
export function giveBackDraft(key: string, text: string, separator = ', '): void {
  const typed = readDraft(key);
  writeDraft(key, typed ? `${text}${separator}${typed}` : text);
}

/** Hear of every draft change. */
export function subscribeDrafts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Forget every draft (tests). */
export function clearDrafts(): void {
  drafts.clear();
  draftsChanged();
}
