import { useQueryClient } from '@tanstack/react-query';
import { type RefObject, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { readNow } from '@/core/http/queryClient.ts';
import { contactQueryKeys, fetchContact } from '@/shared/api/app/contacts-api.ts';
import type { Contact } from '@/shared/api/app/contacts-contracts.ts';
import { leadQueryKeys } from '@/shared/api/app/leads-api.ts';
import { mapApiError, notifyError } from '@/shared/errors/errorHandler.ts';
import { isEarlierSaveLanded, isOutcomeUnknown } from '@/shared/errors/HttpError.ts';
import { mapValidationErrors } from '@/shared/errors/map-validation-errors.ts';
import {
  CONTACT_EDITOR_KEYS,
  CONTACT_EDITOR_NS,
  type ContactEditorValue,
  contactFieldsOf,
  contactValueOf,
} from '@/shared/forms/ContactEditor/index.ts';
import { useUpdateContact } from '@/shared/hooks/useContacts/index.ts';
import { useSaveAttempt } from '@/shared/hooks/useSaveAttempt/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

/** The failed save's toast — one per opening. */
const SAVE_FAILED_TOAST_ID = 'contact-save-failed';

/** The contact an opening edits, and what its typing was built on when that is a save of its own. */
interface EditedContact {
  contact: Contact;
  joinFrom?: ContactEditorValue;
}

/** Two values that write the same contact. */
const writesSame = (a: ContactEditorValue, b: ContactEditorValue) =>
  JSON.stringify(contactFieldsOf(a)) === JSON.stringify(contactFieldsOf(b));

/** The server's words for a refusal: the field's own ("List each number once") before the general. */
function refusalWords(error: unknown): string {
  let words: string | undefined;
  mapValidationErrors(error, (_field, option) => {
    words ??= option.message;
  });
  return words ?? mapApiError(error);
}

/**
 * One opening of the contact editor's save (bug 14): the form closes once the contact is saved, and
 * any failure leaves it open with the typing ({@link useSaveAttempt} — one save at a time, "Not
 * saved" and "Not sure it was saved" with Retry, a refusal in the server's words).
 *
 * @remarks
 * The opening holds the contact it was opened on, so a refetch behind it never lends its
 * `updated_at` to the older typing. "Reload" after someone else's save reads the newest one and
 * hands both to the editor, which joins the two edits. A save whose answer was lost keeps its
 * idempotency key: the same values again get the first answer, and other values are refused when
 * the first had landed — then the contact is read again too, and the lost save's own values are
 * what the typing is measured from, not a colleague's change. Each contact read starts a new key.
 */
export function useContactSave({
  opened,
  doneRef,
  onClose,
}: {
  opened: Contact;
  /** The editor's Done: "Retry" presses it. */
  doneRef: RefObject<(() => void) | null>;
  onClose: () => void;
}) {
  const { t } = useTranslation(CONTACT_EDITOR_NS);
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const [edited, setEdited] = useState<EditedContact>({ contact: opened });
  const { contact } = edited;
  const attempt = useSaveAttempt(SAVE_FAILED_TOAST_ID);
  const update = useUpdateContact({
    oneRecord: `${contact.id}@${contact.updatedAt}`,
    notifyOnError: false,
    successMessage: t(CONTACT_EDITOR_KEYS.updated),
  });
  /** The values sent whose answer never came, the latest last. */
  const unanswered = useRef<ContactEditorValue[]>([]);
  const failed = useRef(false);

  const reload = async ({ ownSaveLanded = false } = {}) => {
    try {
      const fresh = await readNow(queryClient, {
        queryKey: contactQueryKeys.one(organizationId, contact.id),
        queryFn: () => fetchContact(contact.id),
        staleTime: 0,
      });
      const saved = contactValueOf(fresh);
      const own = unanswered.current.find((sent) => writesSame(sent, saved));
      const joinFrom = own ?? (ownSaveLanded ? unanswered.current.at(-1) : undefined);
      unanswered.current = [];
      setEdited({ contact: fresh, joinFrom });
    } catch (error) {
      notifyError(error);
    }
  };

  const save = async (value: ContactEditorValue): Promise<void> => {
    if (!attempt.begin()) return;
    try {
      const saved = await update.mutateAsync({ contact, fields: contactFieldsOf(value) });
      // Opened again before the refetch lands, the editor starts from what was just saved.
      queryClient.setQueryData(contactQueryKeys.one(organizationId, saved.id), saved);
      failed.current = false;
      attempt.done();
      onClose();
    } catch (error) {
      failed.current = true;
      if (isOutcomeUnknown(error)) unanswered.current.push(value);
      const said = attempt.fail(error, {
        retry: () => doneRef.current?.(),
        onStale: () => void reload(),
        conflictWords: {
          changed: t(CONTACT_EDITOR_KEYS.conflict.changed),
          sinceTry: t(CONTACT_EDITOR_KEYS.conflict.sinceTry),
          landed: t(CONTACT_EDITOR_KEYS.conflict.landed),
        },
      });
      if (isEarlierSaveLanded(error)) void reload({ ownSaveLanded: true });
      if (!said) notify.error(refusalWords(error));
    }
  };

  /** Left without saving: the failure's toast goes, and what it was about is read again. */
  const leave = () => {
    attempt.reset();
    if (failed.current) {
      failed.current = false;
      for (const queryKey of [contactQueryKeys.all, leadQueryKeys.all]) {
        void queryClient.invalidateQueries({ queryKey });
      }
    }
    onClose();
  };

  return { edited, saveState: attempt.saveState, save, leave };
}
