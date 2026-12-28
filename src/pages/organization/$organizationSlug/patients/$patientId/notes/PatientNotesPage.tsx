import { useTranslation } from 'react-i18next';

import { isolateText } from '@/lib/bidi-isolate.ts';
import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import type { ContactActivityEntry } from '@/shared/api/app/contact-activities-api.ts';
import { PersonAvatar, shortPersonName } from '@/shared/components/Cells/index.ts';
import { DrawerTextarea } from '@/shared/components/DrawerField/index.ts';
import { EmptyState } from '@/shared/components/EmptyState/index.ts';
import { RetryError } from '@/shared/components/RetryError/index.ts';
import { SkeletonRows } from '@/shared/components/SkeletonRows/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { useAppClock } from '@/shared/hooks/useAppClock/index.ts';
import {
  CONTACT_NOTE_MAX,
  CONTACT_NOTES_FILTER,
  type NoteComposer,
  type UnsentNote,
  useContactActivities,
  useContactActivityAccess,
  useNoteComposer,
} from '@/shared/hooks/useContactActivities/index.ts';
import { MessageSquare } from '@/shared/icons/index.ts';

import { PatientSection } from '../shared/components/PatientSection/index.ts';
import { UnsentNoteStatus } from '../shared/components/UnsentNoteStatus/index.ts';
import { type StaffChip, useStaffLookup } from '../shared/hooks/useStaffLookup/index.ts';
import { usePatientFileContext } from '../shared/patient-file-context.ts';
import { NOTES_KEYS, NOTES_NS, NOTES_TEST_IDS } from './notes.constants.ts';
import { manifest } from './notes.manifest.ts';

/** How many notes a page reads — "Load more" reads the next. */
const PAGE_SIZE = 25;

/**
 * The composer (H:834): a 2-row textarea of up to 500 characters and "Add
 * note" beside it — an empty note does nothing; a note tops the list at once
 * as "Sending…" (`…/activities/add-note`), and what is half typed is kept
 * while another section is open.
 */
function NoteBox({ composer }: { composer: NoteComposer }) {
  const { t } = useTranslation(NOTES_NS);
  return (
    <div className="flex items-end gap-2">
      <DrawerTextarea
        rows={2}
        maxLength={CONTACT_NOTE_MAX}
        value={composer.text}
        onChange={(event) => composer.setText(event.target.value)}
        placeholder={t(NOTES_KEYS.placeholder)}
        aria-label={t(NOTES_KEYS.label)}
        data-testid={NOTES_TEST_IDS.input}
        className="flex-1 leading-normal"
      />
      <Button
        type="button"
        onClick={composer.submit}
        data-testid={NOTES_TEST_IDS.add}
        className="h-9 flex-none rounded-lg px-3.5"
      >
        {t(NOTES_KEYS.add)}
      </Button>
    </div>
  );
}

/**
 * One note (H:834): the author's 28px avatar, "Riya S. · Sep 24 · 15:39" and the note — for one
 * the server does not have yet, where it stands beside the time.
 */
function NoteCard({
  note,
  author,
  unsent,
}: {
  note: ContactActivityEntry;
  author: StaffChip | null;
  unsent?: UnsentNote;
}) {
  const { t } = useTranslation(NOTES_NS);
  const clock = useAppClock();
  return (
    <div
      data-slot="card"
      data-testid={`${NOTES_TEST_IDS.note}-${note.id}`}
      className="bg-card flex gap-2.5 rounded-xl border p-3"
    >
      {author ? (
        <PersonAvatar
          size="list"
          initials={author.initials}
          tone={author.tone}
          className="flex-none"
        />
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col gap-0.75">
        <span className="text-caption text-muted-foreground flex flex-wrap gap-x-2">
          <span>
            {t(NOTES_KEYS.by, {
              // The author isolated; the moment is the rule's (its time isolated within).
              name: author ? isolateText(shortPersonName(author.name)) : '—',
              date: clock.moment(note.occurredAt),
            })}
          </span>
          {unsent ? <UnsentNoteStatus unsent={unsent} /> : null}
        </span>
        <p className="text-field leading-[1.45] break-words whitespace-pre-line">
          {note.body}
        </p>
      </div>
    </div>
  );
}

/**
 * Patient file › Team notes (KICKOFF §6.6; H:834; `patient-file.md:81–90`;
 * §6 #3): one column of at most 760px — the composer, then the person's notes
 * newest first, a page at a time. A team note is a `note` entry of the
 * person's activity on clinozy-be (`GET /app/contacts/:contact_id/activities
 * ?type=note`, `contact_activity:read`; added with `…/add-note`,
 * `contact_activity:create`); it shows in the Activity column too. One on its way
 * says "Sending…", a refused one "Not sent" with Retry. There is
 * no delete and so no Undo — the API has no route for either (G4). "No notes
 * yet" when there are none; the section has no "New …" button.
 */
export function PatientNotesPage() {
  const { t } = useTranslation([NOTES_NS, ERRORS_NS]);
  const { file } = usePatientFileContext();
  const access = useContactActivityAccess();
  const contactId = file?.patient.contactId;
  const notes = useContactActivities(contactId, CONTACT_NOTES_FILTER, {
    limit: PAGE_SIZE,
    enabled: access.reads,
  });
  const staff = useStaffLookup();
  const list = notes.entries;
  const composer = useNoteComposer(contactId);

  return (
    <PatientSection section="notes" data-testid={manifest.testId}>
      <div className="flex min-h-full max-w-190 flex-col gap-2.5 px-(--table-pad-x) pt-3 pb-5">
        {access.writes ? <NoteBox composer={composer} /> : null}
        {composer.unsent.map((unsent) => (
          <NoteCard
            key={unsent.note.id}
            note={unsent.note}
            author={staff(unsent.note.authorId)}
            unsent={unsent}
          />
        ))}
        {access.reads ? (
          <>
            {list.map((note) => (
              <NoteCard key={note.id} note={note} author={staff(note.authorId)} />
            ))}
            {notes.isPending && list.length === 0 ? (
              <SkeletonRows rows={3} avatar label={t(NOTES_KEYS.title)} />
            ) : null}
            {notes.isError && list.length === 0 ? (
              <RetryError
                message={t(ERRORS_KEYS.frontend.query.loadFailed, { ns: ERRORS_NS })}
                onRetry={notes.refetch}
              />
            ) : null}
            {notes.hasNextPage ? (
              <Button
                type="button"
                variant="outline"
                onClick={notes.fetchNextPage}
                isLoading={notes.isFetchingNextPage}
                data-testid={NOTES_TEST_IDS.more}
                className="h-9 self-center rounded-lg px-3.5"
              >
                {t(NOTES_KEYS.loadMore)}
              </Button>
            ) : null}
            {notes.isSuccess && list.length === 0 && composer.unsent.length === 0 ? (
              // The room look in the Team notes lav, centred (change-empty-states R20).
              <EmptyState
                tone="lav"
                icon={<MessageSquare />}
                title={t(NOTES_KEYS.empty)}
              />
            ) : null}
          </>
        ) : null}
      </div>
    </PatientSection>
  );
}
