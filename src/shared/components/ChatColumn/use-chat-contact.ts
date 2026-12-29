import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useContact } from '@/shared/hooks/useContacts/index.ts';

/**
 * The person's contact record, for a host that reads it only for its chat (the patient file, the
 * appointment form): `useContact`, asked only with `contact:read`. Quiet
 * on failure — the chat then offers WhatsApp as it does to a role without the code.
 *
 * @returns The contact once read, and whether its first read is still on its way.
 */
export function useChatContact(contactId: string | undefined) {
  const asks = useAppAccess().canCode('contact:read') && Boolean(contactId);
  const read = useContact(asks ? contactId : undefined, { notifyOnError: false });
  return { contact: read.data, isPending: asks && !read.isFetched };
}
