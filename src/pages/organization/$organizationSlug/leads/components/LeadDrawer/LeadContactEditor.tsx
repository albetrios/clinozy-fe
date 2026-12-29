import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { displayId } from '@/shared/api/app/app-display-id.ts';
import type { Contact } from '@/shared/api/app/contacts-contracts.ts';
import type { LeadRecord } from '@/shared/api/app/leads-contracts.ts';
import type { ContactCardActions } from '@/shared/components/PersonCard/index.ts';
import { RecordDrawerPending } from '@/shared/components/RecordDrawer/index.ts';
import {
  CONTACT_EDITOR_KEYS,
  CONTACT_EDITOR_NS,
  CONTACT_EDITOR_TEST_ID,
  ContactEditor,
  contactValueOf,
} from '@/shared/forms/ContactEditor/index.ts';

import type { ContactOpenings } from './use-contact-opening.ts';
import { useContactSave } from './use-contact-save.ts';

/** One opening of the contact editor over the lead, on the contact as it was then. */
function OpenedContactEditor({
  lead,
  opened,
  open,
  actions,
  onClose,
}: {
  lead: LeadRecord;
  opened: Contact;
  open: boolean;
  actions: ContactCardActions;
  onClose: () => void;
}) {
  const doneRef = useRef<(() => void) | null>(null);
  const { edited, saveState, save, leave } = useContactSave({ opened, doneRef, onClose });
  return (
    <ContactEditor
      open={open}
      value={contactValueOf(edited.contact)}
      joinFrom={edited.joinFrom}
      record={{
        kind: lead.patientId ? 'patient' : 'lead',
        displayId: displayId.lead(lead.leadNumber),
      }}
      onOpenPatientFile={actions.onOpenPatientFile}
      onNewLead={actions.onNewLead}
      onNewAppointment={actions.onNewAppointment}
      onDone={(value) => void save(value)}
      onClose={leave}
      saveState={saveState}
      doneRef={doneRef}
    />
  );
}

/** Edit contact while the person is read again: nothing to edit yet, and Back or × leaves. */
function LeadContactPending({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation(CONTACT_EDITOR_NS);
  return (
    <RecordDrawerPending
      open
      onClose={onClose}
      title={t(CONTACT_EDITOR_KEYS.title)}
      sub={t(CONTACT_EDITOR_KEYS.sub)}
      recordLabel={t(CONTACT_EDITOR_KEYS.steps.identity)}
      content={{ fieldCount: 6 }}
      testId={CONTACT_EDITOR_TEST_ID}
    />
  );
}

/**
 * "Edit contact" over the lead: the contact editor on the person (`GET /app/contacts/:contact_id`).
 * Done saves them with that read's `updated_at` and closes once they are saved — "Contact updated ·
 * applies everywhere" ({@link useContactSave}). The drawer mounts it beside its panes, not in the
 * details: a phone shows one pane at a time, and turning the device would drop the typing and a
 * running save with the pane that goes.
 */
export function LeadContactEditor({
  lead,
  openings,
  actions = {},
}: {
  lead: LeadRecord;
  openings: ContactOpenings;
  actions?: ContactCardActions;
}) {
  const { opening, open, close } = openings;
  if (!opening) return null;
  if (!opening.contact) return <LeadContactPending onClose={close} />;
  return (
    <OpenedContactEditor
      key={opening.number}
      lead={lead}
      opened={opening.contact}
      open={open}
      actions={actions}
      onClose={close}
    />
  );
}
