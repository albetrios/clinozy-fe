import { useState } from 'react';

import type { Channel } from '@/shared/api/app/app-schema.ts';
import type { ChatMessage, ComposerMode } from '@/shared/api/app/messages-contracts.ts';

import {
  canUseMode,
  type ChatContact,
  composerModes,
  initialComposerMode,
  type ReplyHint,
} from './chat-composer.ts';

/**
 * The composer's channel. It is chosen when the chat opens and once more when the person's
 * details arrive after it — unless the member has settled it by then (a pick, a host's ask, a
 * starter, typed text). After that only a channel the person does not have is left, for one they
 * do; a new message never moves it.
 */
export function useComposerChannel({
  messages,
  contact,
  isContactPending = false,
}: {
  messages: readonly ChatMessage[];
  contact: ChatContact;
  /** The person's details are still being read. */
  isContactPending?: boolean;
}) {
  const options = composerModes(contact);
  // Only read details say whether they are on WhatsApp.
  const isKnown = !isContactPending && contact.onWhatsApp !== undefined;
  const [channel, setChannel] = useState(() => ({
    mode: initialComposerMode(messages, contact),
    isSettled: isKnown,
  }));
  const { mode, isSettled } = channel;
  if (isKnown && !(isSettled && canUseMode(options, mode))) {
    setChannel({ mode: initialComposerMode(messages, contact), isSettled: true });
  }
  return {
    mode,
    options,
    /** The member chose this channel. */
    pick: (next: ComposerMode) => setChannel({ mode: next, isSettled: true }),
    /** The member started on the channel shown: it stays. */
    settle: () => setChannel((current) => ({ ...current, isSettled: true })),
    /** Nothing goes out on WhatsApp before we know whether they are on it. */
    isSendHeld: mode === 'whatsapp' && isContactPending,
    /** A failed message may go out again: never on WhatsApp before we know, or to who is not on it. */
    canRetry: (on: Channel) =>
      on !== 'whatsapp' || !(isContactPending || contact.onWhatsApp === false),
    /** The reply hint, without a "Switch" to a channel they are known not to have. */
    offered: (hint: ReplyHint): ReplyHint =>
      hint?.kind === 'mismatch' && isKnown && !canUseMode(options, hint.channel)
        ? null
        : hint,
  };
}
