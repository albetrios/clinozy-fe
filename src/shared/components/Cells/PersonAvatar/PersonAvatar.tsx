import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils.ts';
import type { Tone } from '@/shared/api/app/app-schema.ts';
import { TONE_CLASSES } from '@/shared/app/app-tones.ts';
import { CELLS_KEYS, CELLS_NS } from '@/shared/components/Cells/cells.constants.ts';
import { Avatar, AvatarFallback } from '@/shared/components/ui/avatar.tsx';

/** The "P" badge's 8px glyph — 2/3 of `--text-xs`, so the Type scale axis moves it. */
const BADGE_TEXT = 'text-[length:calc(var(--text-xs)*2/3)]';

/**
 * The avatar sizes the design draws, named for where they sit, with their
 * initials and badge geometry: `disc` 16px — a calendar block's doctor
 * initials (7px, H:2063); `line` 18px inside a line of text — the appointment
 * card's doctor, a calendar block's person (8px, 10px badge, H:2063, H:2093) —
 * and stacked in the Leads Team filter's trigger (H:1712); `chip` 22px in team
 * chips, stacks and picker trigger chips (9px initials, a 7px presence dot,
 * H:1741); `option` 26px in picker rows (9.5px, 12px badge, H:2891); `list`
 * 28px in the Team filter's rows and the Tasks rows' contact (10px, 14px
 * badge, H:1714, H:2148); `roster` 30px in the people
 * popover's rows (10.5px, H:1786); `cell` 32px in table person cells (11px, 14px "P"
 * badge, H:683); `header` 34px in the chat column's contact header (11.5px,
 * 14px badge, H:1830); `strip` 38px in the lead drawer's contact strip (12px,
 * H:1759); `field` 36px in form pickers (12px, H:2756); `identity` 40px in
 * the Account menu's identity row (13px, 12px presence dot; H:545–551);
 * `card` 48px in person cards (15px, 16px badge, 12px presence dot; H:2731,
 * H:2872); `profile` 64px for the user's own photo in Settings. The
 * sub-scale sizes derive from `--text-xs` so the Type scale axis moves them.
 */
const AVATAR_SIZES = {
  disc: {
    root: 'size-4',
    initials: 'text-[length:calc(var(--text-xs)*7/12)]',
    badge:
      'size-2.5 -end-0.75 -bottom-0.75 border-[1.5px] text-[length:calc(var(--text-xs)*11/24)]',
    presence: 'size-2 -end-0.5 -bottom-0.5',
  },
  line: {
    root: 'size-4.5',
    initials: BADGE_TEXT,
    badge:
      'size-2.5 -end-0.75 -bottom-0.75 border-[1.5px] text-[length:calc(var(--text-xs)*11/24)]',
    presence: 'size-2 -end-0.5 -bottom-0.5',
  },
  chip: {
    root: 'size-5.5',
    initials: 'text-[length:calc(var(--text-xs)*0.75)]',
    badge: cn('size-3.5 -end-0.75 -bottom-0.75', BADGE_TEXT),
    presence: 'size-1.75 -end-px -bottom-px border-[1.5px]',
  },
  list: {
    root: 'size-7',
    initials: 'text-[length:calc(var(--text-xs)*5/6)]',
    badge: cn('size-3.5 -end-0.75 -bottom-0.75', BADGE_TEXT),
    presence: 'size-2.5 end-0 bottom-0',
  },
  roster: {
    root: 'size-7.5',
    initials: 'text-tiny',
    badge: cn('size-3.5 -end-0.75 -bottom-0.75', BADGE_TEXT),
    presence: 'size-2.5 end-0 bottom-0',
  },
  option: {
    root: 'size-6.5',
    initials: 'text-[length:calc(var(--text-xs)*19/24)]',
    badge: 'size-3 -end-0.5 -bottom-0.5 text-[length:calc(var(--text-xs)*7/12)]',
    presence: 'size-2.5 -end-0.5 -bottom-0.5',
  },
  cell: {
    root: 'size-8',
    initials: 'text-micro',
    badge: cn('size-3.5 -end-0.75 -bottom-0.75', BADGE_TEXT),
    presence: 'size-2.5 end-0 bottom-0',
  },
  header: {
    root: 'size-8.5',
    initials: 'text-caption',
    badge: cn('size-3.5 -end-0.75 -bottom-0.75', BADGE_TEXT),
    presence: 'size-2.5 end-0 bottom-0',
  },
  strip: {
    root: 'size-9.5',
    initials: 'text-xs',
    badge: cn('size-3.5 -end-0.75 -bottom-0.75', BADGE_TEXT),
    presence: 'size-2.5 end-0 bottom-0',
  },
  field: {
    root: 'size-9',
    initials: 'text-xs',
    badge: cn('size-3.5 -end-0.5 -bottom-0.5', BADGE_TEXT),
    presence: 'size-2.5 end-0 bottom-0',
  },
  identity: {
    root: 'size-10',
    initials: 'text-body',
    badge: cn('size-4 -end-0.75 -bottom-0.75', BADGE_TEXT),
    presence: 'size-3 end-0 bottom-0',
  },
  card: {
    root: 'size-12',
    initials: 'text-title',
    badge: cn('size-4 -end-0.75 -bottom-0.75', BADGE_TEXT),
    presence: 'size-3 end-px bottom-px',
  },
  profile: {
    root: 'size-16',
    initials: 'text-xl',
    badge: cn('size-5 -end-0.5 -bottom-0.5', BADGE_TEXT),
    presence: 'size-3.5 end-0.5 bottom-0.5',
  },
} as const;

/** One of the design's avatar sizes: 16, 18, 22, 26, 28, 30, 32, 34, 36, 38, 40, 48 or 64px. */
export type PersonAvatarSize = keyof typeof AVATAR_SIZES;

/**
 * Presence as the dot shows it: a person card's online / offline, and the
 * signed-in user's own Status (online, away, busy — Appendix E: Busy `--k89`).
 */
export type PersonPresence = 'online' | 'offline' | 'away' | 'busy';

const PRESENCE_DOT: Readonly<Record<PersonPresence, string>> = {
  online: 'bg-presence-online',
  offline: 'bg-border-strong',
  away: 'bg-tone-butter-dot',
  busy: 'bg-now-indicator',
};

/** Props for {@link PersonAvatar}: initials, tone, size and the badge or dot. */
export interface PersonAvatarProps {
  /** Shown in the disc; derive with `personInitials` when the record has none. */
  initials: string;
  /** Patients sage, leads lav, staff their own tone (`ROLE_TONES` / `User.tone`). */
  tone: Tone;
  size?: PersonAvatarSize;
  /** Adds the success-green "P" badge at the bottom inline-end corner. */
  patient?: boolean;
  /**
   * Adds the violet "L" badge there instead — a lead, as the calendar blocks
   * mark them (`k126`, H:5929). `patient` wins when both are set.
   */
  lead?: boolean;
  /** Adds the presence dot (person cards, the user's own avatar). */
  presence?: PersonPresence;
  /**
   * The person's photo, over the initials: they show while it loads and if it
   * fails. Decorative like the disc — name it beside the avatar.
   */
  src?: string | null;
  /**
   * A picked person: a 1.5px ring in the tone's edge colour, 2px off the disc
   * (the Leads Team filter and the people popover's assignee, H:1714, H:1786;
   * the design's ink became the edge in change-shell-polish-and-sign-in, D7).
   */
  selected?: boolean;
  className?: string;
}

/** Whether two links name one stored file: the same address, whatever their signatures say. */
function isSameFile(one: string, other: string): boolean {
  return one.split('?')[0] === other.split('?')[0];
}

/** The link the photo is shown by; none while there is no photo, or the one there is cannot load. */
function usePhotoLink(src: string | null | undefined) {
  // The photo that failed to load: its initials stay, until the src changes.
  const [broken, setBroken] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  // clinozy-be signs a photo's link anew on every read. The file already on screen stays under the
  // link it came by, or every read would fetch it again.
  const link = src && loaded && isSameFile(src, loaded) ? loaded : src;
  const photo = link && link !== broken ? link : null;
  return {
    photo,
    onLoad: () => setLoaded(photo),
    onError: () => {
      setBroken(photo);
      // A kept link runs out after an hour: the next one the server signs is tried again.
      setLoaded(null);
    },
  };
}

/**
 * A person's initials in their tone, optionally with the "P" patient badge or a
 * presence dot. Decorative: the name always sits beside it or in screen-reader
 * text, so the disc itself is hidden from assistive technology.
 */
export function PersonAvatar({
  initials,
  tone,
  size = 'cell',
  patient = false,
  lead = false,
  presence,
  src,
  selected = false,
  className,
}: PersonAvatarProps) {
  const { t } = useTranslation(CELLS_NS);
  const sizing = AVATAR_SIZES[size];
  const { photo, onLoad, onError } = usePhotoLink(src);
  return (
    <span
      aria-hidden="true"
      data-slot="person-avatar"
      className={cn('relative inline-flex shrink-0', className)}
    >
      <Avatar
        className={cn(
          sizing.root,
          selected && [
            TONE_CLASSES[tone].ring,
            'ring-offset-card ring-[1.5px] ring-offset-2',
          ],
        )}
      >
        <AvatarFallback
          className={cn(TONE_CLASSES[tone].surface, sizing.initials, 'font-semibold')}
        >
          {initials}
        </AvatarFallback>
        {photo ? (
          <img
            // Another photo is another element: the browser would paint the last person's face
            // until this one has loaded.
            key={photo}
            src={photo}
            alt=""
            data-testid="person-avatar-photo"
            onLoad={onLoad}
            onError={onError}
            className="absolute inset-0 size-full object-cover"
          />
        ) : null}
      </Avatar>
      {patient || lead ? (
        <span
          data-slot="pill"
          data-testid={patient ? 'patient-badge' : 'lead-badge'}
          className={cn(
            'border-card absolute flex items-center justify-center rounded-full border-2 leading-none font-bold',
            patient ? 'bg-success text-success-foreground' : 'bg-assist text-background',
            sizing.badge,
          )}
        >
          {t(patient ? CELLS_KEYS.patientMark : CELLS_KEYS.leadMark)}
        </span>
      ) : null}
      {presence ? (
        <span
          data-slot="pill"
          data-presence={presence}
          className={cn(
            'border-card absolute rounded-full border-2',
            PRESENCE_DOT[presence],
            sizing.presence,
          )}
        />
      ) : null}
    </span>
  );
}
