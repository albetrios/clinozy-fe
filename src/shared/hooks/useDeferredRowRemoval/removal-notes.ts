import { PRODUCT_NAMESPACE } from '@/lib/product-identity.ts';
import type { DeleteReason } from '@/shared/api/app/app-schema.ts';

/** What a removal behind an Undo takes away. */
const REMOVAL_KINDS = ['member', 'invitation', 'role', 'leave'] as const;

/** What goes: `leave` is the person's own membership. */
export type RemovalKind = (typeof REMOVAL_KINDS)[number];

/**
 * How the membership or role stood when its removal was confirmed, in clinozy-be's own times. Someone
 * added again keeps their membership id, so the id alone does not say that it is the same state.
 */
export interface RemovalSeen {
  /** The row's `updated_at`: moves with every change, a removal and a return included. */
  updatedAt: string;
  /** A membership's `joined_at`, `''` until they join: cleared only when they are added again. */
  joinedAt: string;
}

/**
 * A confirmed removal clinozy-be has not answered yet, as this device remembers it: ids, a reason
 * code and times — never a name, an email or the note the person typed.
 */
export interface RemovalNote {
  /** The membership or role that goes. */
  id: string;
  kind: RemovalKind;
  reason: DeleteReason;
  organizationId: string;
  userId: string;
  /** When it was confirmed (epoch ms, this device's clock). */
  at: number;
  /** Absent when the list held no such times: the removal is then told, never sent again. */
  seen?: RemovalSeen;
}

/** One entry per removal, so two tabs never write over each other's. */
const NOTE_PREFIX = `${PRODUCT_NAMESPACE}:removal:`;

/** Note a removal until clinozy-be has answered it. Without storage nothing is noted. */
export function saveRemovalNote(note: RemovalNote): void {
  try {
    localStorage.setItem(`${NOTE_PREFIX}${note.id}`, JSON.stringify(note));
  } catch {
    /* storage unavailable (private mode, full) — the page itself still sends the removal */
  }
}

/** Forget a removal: answered, undone, or told. */
export function clearRemovalNote(id: string): void {
  try {
    localStorage.removeItem(`${NOTE_PREFIX}${id}`);
  } catch {
    /* storage unavailable — there is no note either */
  }
}

/** The note as written, or `null` for anything else found under the key. */
function parseNote(text: string | null): RemovalNote | null {
  let value: Partial<RemovalNote> | null;
  try {
    value = JSON.parse(text ?? 'null') as Partial<RemovalNote> | null;
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { id, kind, reason, organizationId, userId, at, seen } = value;
  const isNote =
    typeof id === 'string' &&
    typeof organizationId === 'string' &&
    typeof userId === 'string' &&
    typeof at === 'number' &&
    typeof reason === 'string' &&
    (seen === undefined || typeof seen?.updatedAt === 'string') &&
    REMOVAL_KINDS.some((known) => known === kind);
  return isNote ? (value as RemovalNote) : null;
}

/** The removals this person left unanswered in this clinic, on this device. */
export function readRemovalNotes({
  organizationId,
  userId,
}: Pick<RemovalNote, 'organizationId' | 'userId'>): RemovalNote[] {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(NOTE_PREFIX))
      .map((key) => parseNote(localStorage.getItem(key)))
      .filter((note) => note !== null)
      .filter((note) => note.organizationId === organizationId && note.userId === userId);
  } catch {
    return [];
  }
}
