import { RadioGroup as RadioGroupPrimitive } from 'radix-ui';
import {
  type ComponentProps,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import type { UseFormSetError } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils.ts';
import { PICKED_HALO, TONE_CLASSES } from '@/shared/app/app-tones.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { RadioGroup } from '@/shared/components/ui/radio-group.tsx';
import { Textarea } from '@/shared/components/ui/textarea.tsx';
import { useVoiceField, VoiceField } from '@/shared/components/VoiceField/index.ts';
import { mapValidationErrors } from '@/shared/errors/map-validation-errors.ts';
import { TriangleAlert } from '@/shared/icons/index.ts';
import { notify } from '@/shared/notify/index.ts';

import {
  CONFIRM_BUTTON_CLASS,
  CONFIRM_TEST_IDS,
  type ConfirmLayout,
  confirmReasonTestId,
} from './confirm-dialog.constants.ts';
import { ConfirmPanel } from './confirm-panel.tsx';
import {
  type ConfirmReasonChoice,
  type ConfirmReasonKind,
  type ConfirmReasonOption,
  needsNote,
  REASON_KINDS,
  reasonChipTone,
  toReasonChoice,
} from './confirm-reasons.ts';
import { runConfirmedWrite } from './confirmed-write.ts';
import { REASON_CONFIRM_KEYS, REASON_CONFIRM_NS } from './reason-confirm.constants.ts';

/** The note's length cap — the design's 160 (the schema allows 280, `S:134`). */
const NOTE_MAX_LENGTH = 160;

/** The reason variant's settings — `ConfirmDialog`'s `reason` prop. */
export interface ConfirmReasonConfig {
  /** Delete (default), Cancel (purchase orders) or Void (sales): the reasons, action label and effect line. */
  kind?: ConfirmReasonKind;
  /** The record as a grey pill under the title ("Rhea Shah · #2363") — the title never names it. */
  record?: string;
  /** What the person should know first ("4 sessions … are not used yet"), under the effect line. */
  warning?: ReactNode;
  /** Caller-supplied reasons (appointment cancel, photo delete, lead remove); the kind's otherwise. */
  options?: readonly ConfirmReasonOption[];
  /**
   * The reason picked as it opens — a value of `options` (the status
   * popover's "Other" opens it on "Other", waiting for the note; A-A3).
   */
  initial?: string;
  /**
   * Once the write lands: the toast's text ("Priya Shah removed") and the
   * restore its Undo runs, offered for the schema's 10s restore window (D32).
   * `onUndo` surfaces its own failure — a `useAppMutation` write already does.
   */
  undo?: {
    message: string | ((choice: ConfirmReasonChoice) => string);
    onUndo: () => unknown;
  };
}

/** `ConfirmDialog` with `reason` set: the end panel from `md`, a bottom sheet below. */
export interface ReasonConfirmProps {
  open: boolean;
  /** `false` is "Keep it" — the ×, the button, the backdrop and Esc all send it; never mid-write. */
  onOpenChange: (open: boolean) => void;
  /** "<Action> this <record type>?" — "Delete this lead?", never the record's name. */
  title: string;
  /** The one-line effect; the kind's by default. */
  description?: ReactNode;
  /** The action's label; the kind's by default ("Delete", "Cancel order", "Void sale"). */
  confirmLabel?: string;
  /** The dismiss button's label; "Keep it" by default. */
  cancelLabel?: string;
  reason: ConfirmReasonConfig;
  /**
   * The write. Resolving closes the confirm (and offers Undo); throwing keeps it
   * open — a 422 on the reason or note shows at the field, anything else is the
   * caller's to surface.
   */
  onConfirm: (choice: ConfirmReasonChoice) => void | Promise<void>;
}

/** The confirm's own fields, as a 422 can name them. */
interface ReasonFieldErrors {
  reason?: string;
  note?: string;
}

/** Field names clinozy-be can return for the two values: the request's and the entity's. */
const FIELD_OF: Readonly<Record<string, keyof ReasonFieldErrors>> = {
  reason: 'reason',
  deleteReason: 'reason',
  note: 'note',
  deleteNote: 'note',
};

/** A 422's messages for the reason and the note; nothing for any other failure. */
function fieldErrorsOf(error: unknown): ReasonFieldErrors {
  const found: ReasonFieldErrors = {};
  const collect: UseFormSetError<{ reason: string; note: string }> = (
    name,
    { message },
  ) => {
    const field = FIELD_OF[name];
    if (field && message) found[field] ??= message;
  };
  mapValidationErrors(error, collect);
  return found;
}

/** Raise the "<name> removed" toast whose Undo restores — for the 10s restore window. */
function offerUndo(undo: ConfirmReasonConfig['undo'], choice: ConfirmReasonChoice) {
  if (!undo) return;
  const message =
    typeof undo.message === 'function' ? undo.message(choice) : undo.message;
  notify.undo(message, {
    onUndo: () => {
      // The restore reports its own failure (see `undo` above); this only keeps
      // a rejected promise from going unhandled.
      Promise.resolve()
        .then(undo.onUndo)
        .catch(() => undefined);
    },
  });
}

/** Element ids the fields, hint and errors reference each other by. */
interface ReasonIds {
  reasonLabel: string;
  reasonError: string;
  noteError: string;
  hint: string;
}

/**
 * The confirm's working state — the picked chip, the note, field errors and
 * the write in flight — kept above the frame's panel / sheet switch, so a
 * resize across `md` mid-confirm keeps what was picked.
 */
function useReasonDraft({
  open,
  onOpenChange,
  reason,
  onConfirm,
}: Pick<ReasonConfirmProps, 'open' | 'onOpenChange' | 'reason' | 'onConfirm'>) {
  const { t } = useTranslation(REASON_CONFIRM_NS);
  const [picked, setPicked] = useState(reason.initial ?? '');
  const [typed, setTyped] = useState('');
  const [errors, setErrors] = useState<ReasonFieldErrors>({});
  const [busy, setBusy] = useState(false);
  // The visible `busy` lands a render late; this ref is the single-flight guard.
  const busyRef = useRef(false);

  // Every opening starts clean — the last record's reason and note never carry over.
  const [openedAs, setOpenedAs] = useState(open);
  if (open !== openedAs) {
    setOpenedAs(open);
    if (open) {
      setPicked(reason.initial ?? '');
      setTyped('');
      setErrors({});
    }
  }

  const kind = REASON_KINDS[reason.kind ?? 'delete'];
  const options = reason.options ?? kind.options;
  const option = options.find((candidate) => candidate.value === picked);
  const missingNote =
    option !== undefined && needsNote(option.value) && typed.trim() === '';
  let hint = '';
  if (option === undefined) hint = t(REASON_CONFIRM_KEYS.hintPickReason);
  else if (missingNote) hint = t(REASON_CONFIRM_KEYS.hintAddNote);

  const changeOpen = (next: boolean) => {
    if (!busyRef.current) onOpenChange(next);
  };

  const confirm = async () => {
    if (!option || missingNote || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setErrors({});
    const choice = toReasonChoice(
      { value: option.value, label: t(option.labelKey) },
      typed,
    );
    const landed = await Promise.resolve()
      .then(() => runConfirmedWrite(() => onConfirm(choice)))
      .then(
        () => true,
        (error: unknown) => {
          setErrors(fieldErrorsOf(error));
          return false;
        },
      );
    busyRef.current = false;
    setBusy(false);
    if (!landed) return;
    onOpenChange(false);
    offerUndo(reason.undo, choice);
  };

  return {
    kind,
    options,
    picked,
    typed,
    errors,
    busy,
    hint,
    ready: option !== undefined && !missingNote,
    keep: () => changeOpen(false),
    pick: (value: string) => {
      setPicked(value);
      setErrors((current) => ({ ...current, reason: undefined }));
    },
    type: (value: string) => {
      setTyped(value);
      setErrors((current) => ({ ...current, note: undefined }));
    },
    confirm: () => void confirm(),
  };
}

type ReasonDraft = ReturnType<typeof useReasonDraft>;

/**
 * The record pill and the effect line — together the description, so a screen
 * reader hears which record before what will happen to it. The frame's
 * description slot hands its id and props on (`asChild`), so they land on the div.
 */
function ReasonDescription({
  record,
  effect,
  warning,
  ...slot
}: {
  record?: string;
  effect: ReactNode;
  warning?: ReactNode;
} & ComponentProps<'div'>) {
  return (
    <div {...slot} className={cn('flex flex-col gap-1.5', slot.className)}>
      {record ? (
        <span
          data-slot="pill"
          data-testid={CONFIRM_TEST_IDS.record}
          className="bg-muted text-foreground text-detail inline-flex h-6 max-w-full items-center self-start rounded-full px-2.5 font-medium"
        >
          <span className="truncate">{record}</span>
        </span>
      ) : null}
      <span className="text-body text-muted-foreground-strong text-pretty">{effect}</span>
      {/* Always there, never `display: none`: words that arrive late are read out. Empty, it
          takes no room (its gap taken back). */}
      <output data-testid={CONFIRM_TEST_IDS.warning} className="block empty:-mt-1.5">
        {warning ? (
          <span
            className={cn(
              'flex items-start gap-1.5 rounded-lg px-2.5 py-2 text-xs text-pretty',
              TONE_CLASSES.butter.surface,
            )}
          >
            <TriangleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0" />
            <span className="min-w-0">{warning}</span>
          </span>
        ) : null}
      </output>
    </div>
  );
}

const CHIP_CLASS =
  'text-detail inline-flex h-7 items-center px-3 font-medium whitespace-nowrap transition-shadow hover:inset-ring disabled:cursor-not-allowed disabled:opacity-50';

/** A field's message from the server (a 422), announced as it appears. */
function FieldError({
  id,
  testId,
  message,
}: {
  id: string;
  testId: string;
  message?: string;
}) {
  if (!message) return null;
  return (
    <p
      id={id}
      role="alert"
      data-testid={testId}
      className="text-caption text-destructive"
    >
      {message}
    </p>
  );
}

/** "Reason" chips (a radio group) and the note. */
function ReasonFields({ draft, ids }: { draft: ReasonDraft; ids: ReasonIds }) {
  const { t } = useTranslation(REASON_CONFIRM_NS);
  const { errors } = draft;
  const noteRequired = draft.picked !== '' && needsNote(draft.picked);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  // The note takes speech like every note field (the common voice field, feat-write-less D18).
  const voice = useVoiceField({
    multiline: true,
    blocked: draft.busy,
    testId: CONFIRM_TEST_IDS.note,
  });

  // The server turned the note down: take the user straight to it.
  useEffect(() => {
    if (errors.note) noteRef.current?.focus();
  }, [errors.note]);

  return (
    <div className="flex min-h-0 flex-col gap-2 overflow-y-auto px-(--table-pad-x) pt-1 pb-4">
      <span
        id={ids.reasonLabel}
        className="text-micro text-muted-foreground font-semibold tracking-wider uppercase"
      >
        {t(REASON_CONFIRM_KEYS.reason)}
      </span>
      <RadioGroup
        value={draft.picked}
        onValueChange={draft.pick}
        disabled={draft.busy}
        aria-labelledby={ids.reasonLabel}
        aria-describedby={errors.reason ? ids.reasonError : undefined}
        className="flex flex-wrap gap-1.5"
      >
        {draft.options.map((option, index) => (
          <RadioGroupPrimitive.Item
            key={option.value}
            value={option.value}
            data-slot="pill"
            data-testid={confirmReasonTestId(option.value)}
            className={cn(
              CHIP_CLASS,
              'rounded-full',
              reasonChipTone(index),
              // Picked: the tone's 1.5px edge and the shared halo, never its ink.
              draft.picked === option.value && `inset-ring-[1.5px] ${PICKED_HALO}`,
            )}
          >
            {t(option.labelKey)}
          </RadioGroupPrimitive.Item>
        ))}
      </RadioGroup>
      <FieldError
        id={ids.reasonError}
        testId={CONFIRM_TEST_IDS.reasonError}
        message={errors.reason}
      />
      <VoiceField voice={voice}>
        <Textarea
          {...voice.fieldProps}
          ref={noteRef}
          rows={2}
          maxLength={NOTE_MAX_LENGTH}
          value={draft.typed}
          onChange={(event) => draft.type(event.target.value)}
          readOnly={draft.busy}
          aria-label={t(REASON_CONFIRM_KEYS.note)}
          aria-required={noteRequired || undefined}
          aria-invalid={errors.note ? true : undefined}
          aria-describedby={errors.note ? ids.noteError : undefined}
          placeholder={t(
            noteRequired
              ? REASON_CONFIRM_KEYS.noteRequired
              : REASON_CONFIRM_KEYS.notePlaceholder,
          )}
          data-testid={CONFIRM_TEST_IDS.note}
          // A drag that starts in the note selects text; it never pulls the sheet.
          data-vaul-no-drag=""
          className={cn(
            'md:text-body field-sizing-fixed min-h-0 resize-y rounded-lg px-2.5 py-2',
            voice.paddingClass,
          )}
        />
      </VoiceField>
      <FieldError
        id={ids.noteError}
        testId={CONFIRM_TEST_IDS.noteError}
        message={errors.note}
      />
    </div>
  );
}

/** The action: the destructive fill once a reason (and any required note) is in, else muted and `aria-disabled`. */
function ReasonAction({
  layout,
  draft,
  ids,
  label,
}: {
  layout: ConfirmLayout;
  draft: ReasonDraft;
  ids: ReasonIds;
  label: string;
}) {
  return (
    <Button
      type="button"
      variant={draft.ready ? 'destructive' : 'ghost'}
      aria-disabled={draft.ready ? undefined : true}
      aria-describedby={draft.hint ? ids.hint : undefined}
      isLoading={draft.busy}
      onClick={draft.confirm}
      data-testid={CONFIRM_TEST_IDS.accept}
      className={cn(
        CONFIRM_BUTTON_CLASS[layout],
        !draft.ready &&
          'bg-muted text-disabled hover:bg-muted hover:text-disabled cursor-not-allowed',
      )}
    >
      {label}
    </Button>
  );
}

/** What the reason confirm's footer draws. */
interface ReasonFooterOptions {
  draft: ReasonDraft;
  ids: ReasonIds;
  /** "Keep it" — the initial focus. */
  keepRef: RefObject<HTMLButtonElement | null>;
  keepLabel: string;
  actionLabel: string;
}

/**
 * The reason confirm's footer, sized for the frame's `layout`: the hint at its
 * start (its own row on a phone), "Keep it" and the action.
 */
function reasonFooter(
  layout: ConfirmLayout,
  { draft, ids, keepRef, keepLabel, actionLabel }: ReasonFooterOptions,
) {
  return (
    <>
      <span
        id={ids.hint}
        aria-live="polite"
        data-testid={CONFIRM_TEST_IDS.hint}
        className={cn(
          'text-muted-foreground min-w-0 text-xs',
          layout === 'panel'
            ? 'flex-1'
            : 'order-last basis-full text-center empty:hidden',
        )}
      >
        {draft.hint}
      </span>
      <Button
        ref={keepRef}
        type="button"
        variant="outline"
        disabled={draft.busy}
        onClick={draft.keep}
        data-testid={CONFIRM_TEST_IDS.cancel}
        className={CONFIRM_BUTTON_CLASS[layout]}
      >
        {keepLabel}
      </Button>
      <ReasonAction layout={layout} draft={draft} ids={ids} label={actionLabel} />
    </>
  );
}

/**
 * The reason confirm (KICKOFF §3.5, `_patterns.md` › Delete confirm) in the
 * confirm frame — a full-height panel at the inline end from `md`, a bottom
 * sheet below ({@link ConfirmPanel}). One reason chip is required, "Other"
 * also needs a note; the action stays `aria-disabled` with the hint at the
 * footer's start saying why (on a phone the hint takes its own row). Esc, the
 * backdrop, × and "Keep it" all keep the record. A confirmed write closes it
 * and, given `undo`, offers Undo for 10s.
 */
export function ReasonConfirm({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  reason,
  onConfirm,
}: ReasonConfirmProps) {
  const { t } = useTranslation(REASON_CONFIRM_NS);
  const baseId = useId();
  const keepRef = useRef<HTMLButtonElement>(null);
  const draft = useReasonDraft({ open, onOpenChange, reason, onConfirm });
  const ids: ReasonIds = {
    reasonLabel: `${baseId}-reason`,
    reasonError: `${baseId}-reason-error`,
    noteError: `${baseId}-note-error`,
    hint: `${baseId}-hint`,
  };
  const actionLabel = confirmLabel ?? t(draft.kind.actionKey);
  return (
    <ConfirmPanel
      open={open}
      onDismiss={draft.keep}
      busy={draft.busy}
      title={title}
      description={
        <ReasonDescription
          record={reason.record}
          effect={description ?? t(draft.kind.effectKey)}
          warning={reason.warning}
        />
      }
      initialFocusRef={keepRef}
      testId={CONFIRM_TEST_IDS.dialog}
      footer={(layout) =>
        reasonFooter(layout, {
          draft,
          ids,
          keepRef,
          keepLabel: cancelLabel ?? t(REASON_CONFIRM_KEYS.keep),
          actionLabel,
        })
      }
    >
      <ReasonFields draft={draft} ids={ids} />
    </ConfirmPanel>
  );
}
