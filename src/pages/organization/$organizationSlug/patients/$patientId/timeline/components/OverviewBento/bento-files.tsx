import { useTranslation } from 'react-i18next';

import { isolateText } from '@/lib/bidi-isolate.ts';
import { cn } from '@/lib/utils.ts';
import type {
  PatientPhoto,
  PatientPhotoAlbum,
} from '@/shared/api/app/patient-images-contracts.ts';
import { photoName } from '@/shared/api/app/patient-images-contracts.ts';
import { TONE_CLASSES } from '@/shared/app/app-tones.ts';
import { passesPatientFileGate } from '@/shared/app/patient-file-sections.ts';
import { PersonAvatar, shortPersonName } from '@/shared/components/Cells/index.ts';
import { DrawerInput } from '@/shared/components/DrawerField/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useAppClock } from '@/shared/hooks/useAppClock/index.ts';
import {
  CONTACT_NOTE_MAX,
  CONTACT_NOTES_FILTER,
  useContactActivities,
  useNoteComposer,
} from '@/shared/hooks/useContactActivities/index.ts';
import {
  useFreshPhotoLinks,
  usePatientPhotos,
} from '@/shared/hooks/usePatientPhotos/index.ts';
import { usePatientReports } from '@/shared/hooks/usePatientReports/index.ts';
import { Camera, FileIcon, MessageSquare } from '@/shared/icons/index.ts';

import { useTableDay } from '../../../shared/components/PatientSectionTable/index.ts';
import { PhotoThumb } from '../../../shared/components/PhotoThumb/index.ts';
import { UnsentNoteStatus } from '../../../shared/components/UnsentNoteStatus/index.ts';
import { usePhotoDrop } from '../../../shared/hooks/usePhotoDrop/index.ts';
import { usePhotoPaste } from '../../../shared/hooks/usePhotoPaste/index.ts';
import { useSectionFailure } from '../../../shared/hooks/useSectionFailure/index.ts';
import { useStaffLookup } from '../../../shared/hooks/useStaffLookup/index.ts';
import { usePatientFileContext } from '../../../shared/patient-file-context.ts';
import {
  OVERVIEW_CARD_TONES,
  TIMELINE_KEYS,
  TIMELINE_NS,
  TIMELINE_TEST_IDS,
} from '../../timeline.constants.ts';
import { BentoButton, BentoCard, BentoReadState, BentoRow } from './bento-card.tsx';

/** How many records a card lists (H:4996 `slice(0, 3)`). */
const LISTED = 3;

/** How many photos the Photos card shows (H:4992 `slice(0, 8)`). */
const THUMBS = 8;

/** What a card's head opens: none for a member who may not. */
interface CardLinks {
  onOpen: (() => void) | null;
}

/** What a card's head opens and adds: each none for a member who may not. */
interface NewCardLinks extends CardLinks {
  onNew?: { label: string; run: () => void } | null;
}

/** The card's "Add photos" tile — the first of the thumbnails, for a member who uploads. */
function AddPhotosTile({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation(TIMELINE_NS);
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={TIMELINE_TEST_IDS.photosAdd}
      className="border-border-strong text-muted-foreground-strong hover:border-muted-foreground hover:bg-canvas hover:text-foreground flex aspect-square flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed transition-colors"
    >
      <Camera aria-hidden="true" className="size-5" />
      <span className="text-caption px-1 text-center leading-tight font-medium">
        {t(TIMELINE_KEYS.photos.add)}
      </span>
    </button>
  );
}

/** The empty card as one drop zone: drop, paste or click (change-patient-overview-photos `BRIEF.md:21–22`). */
function PhotosDropZone({ onClick, testId }: { onClick: () => void; testId: string }) {
  const { t } = useTranslation(TIMELINE_NS);
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className="border-border-strong hover:border-muted-foreground hover:bg-canvas flex min-h-30 flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-6 text-center transition-colors"
    >
      <span
        aria-hidden="true"
        className={cn(
          'flex size-10 items-center justify-center rounded-xl',
          TONE_CLASSES[OVERVIEW_CARD_TONES.photos].surface,
        )}
      >
        <Camera className="size-5" />
      </span>
      <span className="text-body text-foreground-soft font-medium">
        {t(TIMELINE_KEYS.photos.drop)}
      </span>
      <span className="text-muted-foreground text-xs">
        {t(TIMELINE_KEYS.photos.dropBody)}
      </span>
    </button>
  );
}

/** One photo of the card: its thumbnail with its album's pill, opening Photos on that album. */
function PhotoTile({
  photo,
  onAlbum,
  onLinkFailed,
  testId,
}: {
  photo: PatientPhoto;
  onAlbum: (album: PatientPhotoAlbum) => void;
  onLinkFailed: ReturnType<typeof useFreshPhotoLinks>;
  testId: string;
}) {
  const { t } = useTranslation(TIMELINE_NS);
  const album = t(TIMELINE_KEYS.photos.albums[photo.album]);
  return (
    <button
      type="button"
      onClick={() => onAlbum(photo.album)}
      title={photoName(photo)}
      // The album chip it shows, then the photo (WCAG 2.5.3 Label in Name).
      aria-label={`${album} · ${photoName(photo)}`}
      data-testid={testId}
      className="bg-muted hover:border-muted-foreground relative aspect-square overflow-hidden rounded-lg border transition-colors"
    >
      <PhotoThumb src={photo.thumbnailUrl} onLinkFailed={onLinkFailed} />
      <span
        data-slot="pill"
        className="bg-card/90 text-tiny text-muted-foreground-strong absolute start-1 bottom-1 flex h-4.5 items-center rounded-full px-1.5 font-medium"
      >
        {album}
      </span>
    </button>
  );
}

/** The card's photos in a grid, after the "Add photos" tile of a member who uploads; nothing without one. */
function PhotoTiles({
  photos,
  onUpload,
  ...tile
}: Omit<Parameters<typeof PhotoTile>[0], 'photo'> & {
  photos: readonly PatientPhoto[];
  onUpload: (() => void) | null;
}) {
  if (photos.length === 0) return null;
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2">
      {onUpload ? <AddPhotosTile onClick={onUpload} /> : null}
      {photos.map((photo) => (
        <PhotoTile key={photo.id} photo={photo} {...tile} />
      ))}
    </div>
  );
}

/**
 * Photos (H:772, H:4992): the newest eight (`GET …/images`, one page) — each the
 * photo from its `thumbnail_url` (the thumbnail, else the full photo — D86), named for the reader, with its album's pill,
 * opening Photos on that album — and the server's count. For a member who
 * uploads it is an upload target too (change-patient-overview-photos): "Upload"
 * in the head, an "Add photos" tile before the thumbnails, files dropped on the
 * card or an image pasted on the Overview filed in General, and — with no photo
 * yet — the card one drop zone. A reader keeps "No photos yet · upload the first" — or, where the
 * Private album is not theirs to see, "No photos you can see".
 */
export function PhotosBentoCard({
  onOpen,
  onUpload,
  onAlbum,
  className,
}: CardLinks & {
  onUpload: (() => void) | null;
  onAlbum: (album: PatientPhotoAlbum) => void;
  className?: string;
}) {
  const { t } = useTranslation(TIMELINE_NS);
  const { patientId, photos: uploads } = usePatientFileContext();
  // The server leaves the Private album out for a member who may not open it.
  const privateAlbum = passesPatientFileGate(useAppAccess(), 'privateAlbum');
  const photos = usePatientPhotos(patientId, { limit: THUMBS });
  const onLinkFailed = useFreshPhotoLinks(patientId);
  const toGeneral = onUpload
    ? (files: FileList | readonly File[]) => uploads.upload(files, 'general')
    : null;
  const drop = usePhotoDrop(toGeneral);
  usePhotoPaste(toGeneral);
  const rows = photos.photos.slice(0, onUpload ? THUMBS - 1 : THUMBS);
  const title = t(TIMELINE_KEYS.cards.photos);
  const testId = TIMELINE_TEST_IDS.card('photos');
  const failure = useSectionFailure(photos, {
    hasRows: rows.length > 0,
    listId: `patient-photos:${patientId}`,
  });
  const emptyDropZone = onUpload && photos.isSuccess && rows.length === 0;
  return (
    <div
      {...drop.handlers}
      data-dropping={drop.over || undefined}
      className={cn(
        'h-full min-w-0 rounded-xl transition-shadow',
        drop.over && 'ring-primary ring-2',
        className,
      )}
    >
      <BentoCard
        card="photos"
        title={title}
        icon={Camera}
        count={photos.total ?? undefined}
        actions={
          onUpload ? (
            <BentoButton onClick={onUpload} testId={`${testId}-upload`}>
              {t(TIMELINE_KEYS.photos.upload)}
            </BentoButton>
          ) : null
        }
        onOpen={onOpen}
      >
        <PhotoTiles
          photos={rows}
          onUpload={onUpload}
          onAlbum={onAlbum}
          onLinkFailed={onLinkFailed}
          testId={`${testId}-thumb`}
        />
        {emptyDropZone ? (
          <PhotosDropZone onClick={onUpload} testId={`${testId}-empty`} />
        ) : (
          <BentoReadState
            read={{ ...photos, failure }}
            empty={rows.length === 0}
            label={title}
            emptyTitle={t(
              privateAlbum
                ? TIMELINE_KEYS.photos.empty
                : TIMELINE_KEYS.photos.emptyPartly,
            )}
            section="images"
            testId={testId}
          />
        )}
      </BentoCard>
    </div>
  );
}

/**
 * Reports (H:777, H:4998): "Upload report"; the newest three (`GET …/reports`, one page) — the
 * name over "Lab · 20 Sep" — each opening Reports; the server's count; "No reports yet".
 */
export function ReportsBentoCard({ onOpen, onNew }: NewCardLinks) {
  const { t } = useTranslation(TIMELINE_NS);
  const { patientId } = usePatientFileContext();
  const day = useTableDay();
  const reports = usePatientReports(patientId, { limit: LISTED });
  const rows = reports.data?.reports ?? [];
  const failure = useSectionFailure(reports, {
    hasRows: rows.length > 0,
    listId: `patient-reports:${patientId}`,
  });
  const title = t(TIMELINE_KEYS.cards.reports);
  const testId = TIMELINE_TEST_IDS.card('reports');
  return (
    <BentoCard
      card="reports"
      title={title}
      icon={FileIcon}
      count={reports.data?.total}
      onNew={onNew}
      onOpen={onOpen}
    >
      {rows.length > 0 ? (
        <div className="flex flex-col">
          {rows.slice(0, LISTED).map((report) => (
            <BentoRow
              key={report.id}
              title={report.name}
              sub={t(TIMELINE_KEYS.reports.sub, {
                type: t(TIMELINE_KEYS.reports.types[report.type]),
                date: isolateText(day(report.date)),
              })}
              onClick={() => onOpen?.()}
              testId={`${testId}-row`}
            />
          ))}
        </div>
      ) : null}
      <BentoReadState
        read={{ ...reports, failure }}
        empty={rows.length === 0}
        label={title}
        emptyTitle={t(TIMELINE_KEYS.reports.empty)}
        section="reports"
        emptyAction={onNew}
        testId={testId}
      />
    </BentoCard>
  );
}

/**
 * Team notes (H:778, H:4999; §6 #3): the person's `note`
 * entries on clinozy-be (`GET /app/contacts/:contact_id/activities?type=note`,
 * the newest three, the server's count) with their author and time, under any
 * the server does not have yet ("Sending…", "Not sent" with Retry); the
 * composer — "Write a note for the team…" and "Post", Enter posting it
 * (`…/activities/add-note`) — for a member who adds notes; "No notes yet".
 */
export function NotesBentoCard({ onOpen, canPost }: CardLinks & { canPost: boolean }) {
  const { t } = useTranslation(TIMELINE_NS);
  const { patientId, file } = usePatientFileContext();
  const contactId = file?.patient.contactId;
  const notes = useContactActivities(contactId, CONTACT_NOTES_FILTER, { limit: LISTED });
  const failure = useSectionFailure(notes, {
    hasRows: notes.entries.length > 0,
    listId: `patient-notes:${patientId}`,
  });
  const composer = useNoteComposer(contactId);
  const staff = useStaffLookup();
  const clock = useAppClock();
  const rows = [
    ...composer.unsent.map((unsent) => ({ note: unsent.note, unsent })),
    ...notes.entries.slice(0, LISTED).map((note) => ({ note, unsent: undefined })),
  ];
  const title = t(TIMELINE_KEYS.cards.notes);
  const K = TIMELINE_KEYS.notes;
  return (
    <BentoCard
      card="notes"
      title={title}
      icon={MessageSquare}
      count={notes.total ?? undefined}
      onOpen={onOpen}
    >
      {canPost ? (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            composer.submit();
          }}
        >
          <DrawerInput
            value={composer.text}
            onChange={(event) => composer.setText(event.target.value)}
            maxLength={CONTACT_NOTE_MAX}
            placeholder={t(K.placeholder)}
            aria-label={t(K.label)}
            dictation
            boxClassName="min-w-0 flex-1"
            data-testid={TIMELINE_TEST_IDS.noteInput}
            className="bg-canvas min-w-0 flex-1 px-3"
          />
          <Button
            type="submit"
            variant="outline"
            data-testid={TIMELINE_TEST_IDS.notePost}
            className="text-body h-9 flex-none rounded-lg px-3.5"
          >
            {t(K.post)}
          </Button>
        </form>
      ) : null}
      {rows.length > 0 ? (
        <div className="flex flex-col gap-2">
          {rows.map(({ note, unsent }) => {
            const author = staff(note.authorId);
            return (
              <div key={note.id} className="flex items-start gap-2.5">
                {author ? (
                  <PersonAvatar
                    size="chip"
                    initials={author.initials}
                    tone={author.tone}
                    src={author.avatarUrl}
                    className="flex-none"
                  />
                ) : null}
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-body leading-[1.45] break-words">
                    {note.body}
                  </span>
                  <span className="text-caption text-muted-foreground flex flex-wrap gap-x-2">
                    <span>
                      {t(K.by, {
                        name: author ? shortPersonName(author.name) : '—',
                        date: clock.moment(note.occurredAt),
                      })}
                    </span>
                    {unsent ? <UnsentNoteStatus unsent={unsent} /> : null}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      ) : null}
      <BentoReadState
        read={{ ...notes, failure }}
        // A note still on its way says nothing of the ones that could not be read.
        empty={rows.length === 0 || failure !== null}
        label={title}
        emptyTitle={t(K.empty)}
        section="notes"
        testId={TIMELINE_TEST_IDS.card('notes')}
      />
    </BentoCard>
  );
}
