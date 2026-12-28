import { useTranslation } from 'react-i18next';

import {
  CHAT_COLUMN_KEYS,
  CHAT_COLUMN_NS,
} from '@/shared/components/ChatColumn/chat-column.constants.ts';
import type { UnsentNote } from '@/shared/hooks/useContactActivities/index.ts';

/**
 * Where a team note the server does not have yet stands, in the chat's words (D22): "Sending…",
 * or "Not sent" with Retry and Discard.
 */
export function UnsentNoteStatus({ unsent }: { unsent: UnsentNote }) {
  const { t } = useTranslation(CHAT_COLUMN_NS);
  if (unsent.state === 'sending')
    return <span>{t(CHAT_COLUMN_KEYS.delivery.sending)}</span>;
  return (
    <>
      <span className="text-destructive font-medium">
        {t(CHAT_COLUMN_KEYS.delivery.notSent)}
      </span>
      <button
        type="button"
        onClick={unsent.retry}
        data-testid={`patient-note-retry-${unsent.note.id}`}
        className="text-foreground font-semibold underline underline-offset-2"
      >
        {t(CHAT_COLUMN_KEYS.delivery.retry)}
      </button>
      <button
        type="button"
        onClick={unsent.discard}
        data-testid={`patient-note-discard-${unsent.note.id}`}
        className="underline underline-offset-2"
      >
        {t(CHAT_COLUMN_KEYS.delivery.discard)}
      </button>
    </>
  );
}
