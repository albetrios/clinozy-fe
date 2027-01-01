import { useCallback, useEffect, useRef, useState } from 'react';
import type { FieldValues, UseFormReturn, UseFormSetError } from 'react-hook-form';
import { z } from 'zod';

import { alwaysWritesYear } from '@/lib/i18n/format.ts';
import { localDateOf } from '@/shared/api/app/app-time.ts';
import { BRANCH_PLACE_LIMITS } from '@/shared/api/app/branch-places-contracts.ts';
import { apiErrorReason, notifyError } from '@/shared/errors/errorHandler.ts';
import { isHttpError } from '@/shared/errors/HttpError.ts';
import { mapValidationErrors } from '@/shared/errors/map-validation-errors.ts';
import { useAppToday } from '@/shared/hooks/useClinicTimeZone/index.ts';
import { useLocaleFormat } from '@/shared/hooks/useLocaleFormat/index.ts';

import { BRANCHES_KEYS } from '../../branches.constants.ts';

const K = BRANCHES_KEYS.drawer.places;

/**
 * An add or rename row's one field (KICKOFF §5 Places & days: RHF + Zod per row): a room's or
 * machine's name, 1–60 characters once trimmed. Messages are `branches` keys the row reads out.
 */
export const placeNameSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, K.nameMissing)
    .max(BRANCH_PLACE_LIMITS.name, K.nameTooLong),
});

/** A new holiday: its date, then its label (1–60 characters once trimmed). */
export const holidaySchema = z.object({
  date: z
    .string()
    .nullable()
    .refine((date) => Boolean(date), K.dateMissing),
  label: z
    .string()
    .trim()
    .min(1, K.labelMissing)
    .max(BRANCH_PLACE_LIMITS.label, K.labelTooLong),
});

/** The holiday row's starting values: no date, no label. */
export const EMPTY_HOLIDAY: z.input<typeof holidaySchema> = { date: null, label: '' };

/** Who may do what in "Places & days" — the `branch:*` codes, as the server checks them. */
export interface BranchPlacesAccess {
  /** `branch:create` — the add rows. */
  canAdd: boolean;
  /** `branch:update` — rename, and the on / off switch (shown, disabled, without it). */
  canEdit: boolean;
  /** `branch:delete` — Remove, with its Undo. */
  canRemove: boolean;
}

/** Nothing but reading: the access a member without any `branch:*` write has. */
export const READ_ONLY_PLACES: BranchPlacesAccess = {
  canAdd: false,
  canEdit: false,
  canRemove: false,
};

/** A row that holds typed text, as Save branch takes it along. */
export interface PlaceRowDraft {
  /** Whether the row can be saved as typed; a broken rule is shown at its field. */
  check: () => Promise<boolean>;
  /** Save the row. `false` when it was refused — the row says why and keeps its text. */
  save: () => Promise<boolean>;
}

/** A row editor tells the drawer about the text it holds (its key and its draft; null for none). */
export type PlaceDraftReport = (key: string, draft: PlaceRowDraft | null) => void;

/**
 * Which row editors hold text not yet saved. "Discard changes?" asks for them, their step stays
 * mounted while it is collapsed, and Save branch saves them with the branch: `check` first, so a
 * half-filled row holds the whole save back, then `save` once the branch went through. An editor
 * that closes reports none.
 */
export function usePlaceDrafts() {
  const drafts = useRef(new Map<string, PlaceRowDraft>());
  const [dirty, setDirty] = useState(false);
  const report = useCallback<PlaceDraftReport>((key, draft) => {
    if (draft) drafts.current.set(key, draft);
    else drafts.current.delete(key);
    setDirty(drafts.current.size > 0);
  }, []);
  /** Every row in turn, so each says what is wrong with it. */
  const everyRow = async (run: (draft: PlaceRowDraft) => Promise<boolean>) => {
    let all = true;
    for (const draft of [...drafts.current.values()]) all = (await run(draft)) && all;
    return all;
  };
  return {
    dirty,
    report,
    check: () => everyRow((draft) => draft.check()),
    save: () => everyRow((draft) => draft.save()),
  };
}

/** A row's draft over its form: its rules, then its own save (`false` when it was refused). */
export function rowDraftOf<TInput extends FieldValues, TOutput extends FieldValues>(
  form: UseFormReturn<TInput, unknown, TOutput>,
  write: (values: TOutput) => Promise<boolean>,
): PlaceRowDraft {
  return {
    check: () => form.trigger(),
    save: async () => {
      let saved = false;
      await form.handleSubmit(async (values) => {
        saved = await write(values);
      })();
      return saved;
    },
  };
}

/** Report a row editor's typed text up — its latest draft — and none once it closes. */
export function useReportDraft(
  key: string,
  draft: PlaceRowDraft | null,
  report: PlaceDraftReport,
) {
  useEffect(() => {
    report(key, draft);
  });
  useEffect(() => () => report(key, null), [key, report]);
}

/**
 * What a refused row write shows. Someone else's change first (`409 record_changed`): the
 * server's reason as a toast, and the list read again. A reasonless 409 is a name (or day) the
 * branch already has: `onTaken` says so at the field. A 400 naming a field the row holds
 * outlines it there; anything else is one toast.
 */
export function reportRowWriteFailure(
  error: unknown,
  {
    onTaken,
    fields = {},
    setFieldError,
    onStale,
  }: {
    onTaken: () => void;
    /** The server's field names (as the error mapper spells them) → the row's own. */
    fields?: Readonly<Record<string, string>>;
    setFieldError?: (field: string, message: string) => void;
    onStale?: () => void;
  },
): void {
  const reason = apiErrorReason(error);
  if (reason === 'record_changed') {
    notifyError(error);
    onStale?.();
    return;
  }
  if (isHttpError(error) && error.status === 409 && !reason) {
    onTaken();
    return;
  }
  let shown = false;
  const collect: UseFormSetError<FieldValues> = (name, { message }) => {
    const field = fields[name];
    if (field && message && setFieldError) {
      setFieldError(field, message);
      shown = true;
    }
  };
  mapValidationErrors(error, collect);
  if (!shown) notifyError(error);
}

/**
 * Marks an open rename row: Esc there cancels the rename, and the branch drawer lets it — it does
 * not close (`isInlineEditEscape`, the drawer's `onEscapeKeyDown`).
 */
export const INLINE_EDIT_ATTRIBUTE = 'data-inline-edit';

/** Whether an Esc began inside an open rename row — the row takes it, not the drawer. */
export function isInlineEditEscape(event: KeyboardEvent): boolean {
  return (
    event.target instanceof Element &&
    event.target.closest(`[${INLINE_EDIT_ATTRIBUTE}]`) !== null
  );
}

/** A list's rows: hairlines between them, none after the last. */
export const PLACE_ROW_CLASS =
  'border-b-muted flex min-h-11 min-w-0 items-center gap-2.5 border-b py-1.5 last:border-b-0';

/**
 * A holiday's day as the rows say it — "Sun, 8 Nov", with the year when it is not this one
 * or a date format was chosen.
 * Civil dates: the clinic's calendar day, never shifted by the viewer's zone.
 */
export function useHolidayDay() {
  const { formatDate, prefs } = useLocaleFormat();
  const thisYear = useAppToday().slice(0, 4);
  return useCallback(
    (date: string) =>
      formatDate(
        localDateOf(date),
        {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          ...(date.startsWith(thisYear) && !alwaysWritesYear(prefs)
            ? {}
            : { year: 'numeric' }),
        },
        { civilDay: true },
      ),
    [formatDate, prefs, thisYear],
  );
}
