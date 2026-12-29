import { type KeyboardEvent, useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { isolateText } from '@/lib/bidi-isolate.ts';
import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import { copyText } from '@/lib/sensitive-clipboard.ts';
import { cn } from '@/lib/utils.ts';
import {
  CONTACT_CHANNELS,
  CONTACT_PREFERENCE_TAGS_MAX,
} from '@/shared/api/app/contacts-contracts.ts';
import { APP_KEYS, APP_NS } from '@/shared/app/app.constants.ts';
import { formatAppPhone } from '@/shared/app/app-phone.ts';
import { TONE_CLASSES } from '@/shared/app/app-tones.ts';
import {
  DrawerChips,
  DrawerField,
  drawerFieldErrorId,
  DrawerInput,
  DrawerPhoneInput,
} from '@/shared/components/DrawerField/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/shared/components/ui/tooltip.tsx';
import { Copy, InstagramMark, WhatsAppMark, X } from '@/shared/icons/index.ts';
import { notify } from '@/shared/notify/index.ts';

import {
  CONTACT_CHANNEL_STYLES,
  CONTACT_EDITOR_KEYS,
  CONTACT_EDITOR_NS,
} from './contact-editor.constants.ts';
import type { ContactOtherValues } from './contact-editor-join.ts';
import {
  CONTACT_HANDLE_MAX,
  CONTACT_NAME_MAX,
  CONTACT_PREFERENCE_PRESETS,
  CONTACT_REACH_MAX,
  type ContactEditorPhone,
  type ContactEditorValue,
  contactNumberOf,
  type ContactProblems,
  customPreferenceLabel,
  type CustomPreferenceProblem,
  isPresetPreference,
  preferenceLimits,
  withPrimaryPhone,
} from './contact-editor-value.ts';

const K = CONTACT_EDITOR_KEYS;

/** A 32px dashed "add" button (H:1973, H:1978): the outline `Button` at 13px/400. */
const ADD_BUTTON =
  'bg-card hover:bg-muted border-border-strong gap-1.25 self-start border-dashed px-2.5 font-normal shadow-none';

/** A 32px "×" beside a number or a handle, on the outline `Button`. */
const REMOVE_BUTTON =
  'bg-card text-muted-foreground hover:bg-muted hover:text-foreground shadow-none';

/**
 * A list's row numbers, 1…n. Rows here are positions — a number or a handle
 * being typed has no other identity, and the primary is always the first —
 * so each row keys by its ordinal.
 */
function ordinalsOf(rows: readonly unknown[]): number[] {
  return rows.map((_, at) => at + 1);
}

/** What both steps read and write. */
interface ContactStepProps {
  value: ContactEditorValue;
  /** Takes the edit — `false` when it does not (a save runs), and then nothing may say it did. */
  onChange: (next: ContactEditorValue) => boolean;
  /** What Done refused, live: a corrected field is no longer in it. */
  problems: ContactProblems | null;
  testId: string;
}

/** Done was refused over this step: its first problem takes the focus, once. */
export interface ContactStepFocus {
  focusProblem: boolean;
  onProblemFocused: () => void;
}

/** The step's root: once Done is refused, the first field with an error in it is focused. */
function useProblemFocus({ focusProblem, onProblemFocused }: ContactStepFocus) {
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusProblem) return;
    rootRef.current
      ?.querySelector<HTMLElement>('[aria-invalid="true"], [data-problem]')
      ?.focus();
    onProblemFocused();
  }, [focusProblem, onProblemFocused]);
  return rootRef;
}

/** An error of a field or of a whole list; a list's takes the focus itself. */
function ProblemLine({
  id,
  ofList = false,
  className,
  children,
}: {
  id?: string;
  ofList?: boolean;
  className?: string;
  children: string;
}) {
  return (
    <p
      id={id}
      role="alert"
      {...(ofList && { tabIndex: -1, 'data-problem': '' })}
      // Focused by Done, not by the keyboard alone: underlined, whatever moved the focus here.
      className={cn('text-destructive text-xs focus:underline', className)}
    >
      {children}
    </p>
  );
}

/** The ids that describe a field — its error, what someone else saved — or none. */
const describedBy = (...ids: (string | false)[]): string | undefined =>
  ids.filter(Boolean).join(' ') || undefined;

/**
 * What someone else saved in a field changed here too: said, never an error. The region stays
 * while the line comes and goes, so a screen reader hears it.
 */
function OtherLine({
  id,
  className,
  children,
}: {
  id: string;
  className?: string;
  children: string | undefined;
}) {
  return (
    <output className="contents">
      {children ? (
        <span id={id} className={cn('text-muted-foreground text-xs', className)}>
          {children}
        </span>
      ) : null}
    </output>
  );
}

/** A number as it reads: "+91 98250 11241", or its digits while it is not one yet. */
function phoneText(row: ContactEditorPhone): string {
  const stored = contactNumberOf(row);
  return stored ? formatAppPhone(stored) : row.digits;
}

/** The lines of {@link ContactOtherValues}, each in its field's words. */
function useOtherWords(others: ContactOtherValues) {
  const { t } = useTranslation(CONTACT_EDITOR_NS);
  const { t: tApp } = useTranslation(APP_NS);
  const saved = (value: string | undefined) =>
    value && t(K.other.saved, { value: isolateText(value) });
  const { firstName, lastName, defaultChannel, primary } = others;
  return {
    firstName: saved(firstName),
    lastName: lastName === '' ? t(K.other.noLastName) : saved(lastName),
    defaultChannel: saved(defaultChannel && tApp(APP_KEYS.channels[defaultChannel])),
    primary:
      primary && t(K.other.primary, { value: isolateText(phoneText(primary), 'ltr') }),
  };
}

/**
 * The ID chip (H:1969): the record's own id to copy (D32), and the help beside
 * it. The id always reads left to right; the copy glyph keeps the page's side.
 */
function ContactIdRow({ recordId, testId }: { recordId: string | null; testId: string }) {
  const { t } = useTranslation(CONTACT_EDITOR_NS);
  const copy = async () => {
    if (!recordId) return;
    // A blocked clipboard copies nothing; the id stays on screen to read.
    if (await copyText(recordId)) {
      notify.success(t(K.idCopied, { id: isolateText(recordId, 'ltr') }));
    }
  };
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      {recordId ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => void copy()}
              aria-label={t(K.idAria, { id: recordId })}
              data-testid={`${testId}-id`}
              className="group/copy bg-muted text-muted-foreground-strong hover:bg-muted-strong text-caption inline-flex h-8 items-center gap-1.25 rounded-lg border px-2.25 font-mono font-medium"
            >
              <span dir="ltr">{recordId}</span>
              <Copy
                aria-hidden="true"
                className="size-3 opacity-0 transition-opacity duration-150 group-hover/copy:opacity-100 group-focus-visible/copy:opacity-100"
              />
            </button>
          </TooltipTrigger>
          <TooltipContent>{t(K.idTooltip)}</TooltipContent>
        </Tooltip>
      ) : null}
      <span className="text-muted-foreground text-micro">{t(K.idHelp)}</span>
    </div>
  );
}

/** Whether they are on WhatsApp on a number. */
function WhatsAppToggle({
  on,
  onToggle,
  testId,
}: {
  on: boolean;
  onToggle: () => void;
  testId: string;
}) {
  const { t } = useTranslation(CONTACT_EDITOR_NS);
  const { t: tApp } = useTranslation(APP_NS);
  return (
    <button // NOSONAR(S6819): styled-button toggle; a native checkbox input cannot hold this chip
      type="button"
      role="checkbox"
      aria-checked={on}
      title={t(on ? K.whatsAppOn : K.whatsAppOff)}
      onClick={onToggle}
      data-testid={testId}
      className={cn(
        'flex h-9 flex-none items-center gap-1.5 rounded-lg border ps-2 pe-2.5 text-xs font-medium whitespace-nowrap transition-colors',
        on
          ? cn(
              TONE_CLASSES.sage.surface,
              'border-transparent',
              TONE_CLASSES.sage.selected,
            )
          : 'bg-card text-muted-foreground',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'text-tiny flex size-4 items-center justify-center rounded-md border-[1.5px] font-bold',
          on
            ? 'bg-tone-sage-foreground border-tone-sage-foreground text-background'
            : 'border-border-strong bg-card',
        )}
      >
        {on ? '✓' : null}
      </span>
      <WhatsAppMark aria-hidden="true" className="size-3" />
      {tApp(APP_KEYS.channels.whatsapp)}
    </button>
  );
}

/** One number's row (H:1972): the "+91" field, ★ Primary / ☆ Set primary, WhatsApp, ×. */
function PhoneRow({
  value,
  index,
  onChange,
  problems,
  other,
  testId,
}: ContactStepProps & {
  index: number;
  /** The main number someone else picked, under this one. */
  other?: string;
}) {
  const { t } = useTranslation(CONTACT_EDITOR_NS);
  const errorId = useId();
  const otherId = useId();
  const row = value.phones[index];
  if (!row) return null;
  const primary = index === 0;
  const n = index + 1;
  const problem = problems?.phones[index];
  const setPhones = (phones: ContactEditorValue['phones']) =>
    onChange({ ...value, phones });
  const makePrimary = () => {
    if (primary) return;
    if (!setPhones(withPrimaryPhone(value.phones, index))) return;
    notify.success(t(K.primaryChanged, { number: isolateText(phoneText(row), 'ltr') }));
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <DrawerPhoneInput
        value={row.digits}
        onChange={(digits) =>
          setPhones(
            value.phones.map((entry, at) =>
              at === index ? { ...entry, digits } : entry,
            ),
          )
        }
        aria-label={t(K.mobileAria, { n })}
        aria-invalid={problem ? true : undefined}
        aria-describedby={describedBy(problem ? errorId : false, other ? otherId : false)}
        placeholder="98250 11241"
        data-testid={`${testId}-mobile-${n}`}
        className="min-w-40 flex-1"
      />
      {/* Right under its number on a phone; under the whole row where the buttons sit beside it. */}
      {problem ? (
        <ProblemLine id={errorId} className="basis-full sm:order-last">
          {t(K.problems[problem])}
        </ProblemLine>
      ) : null}
      {primary ? (
        <OtherLine id={otherId} className="basis-full sm:order-last">
          {other}
        </OtherLine>
      ) : null}
      {/* The row's buttons wrap together under a narrow number field. */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          aria-pressed={primary}
          title={t(primary ? K.primaryTitle : K.setPrimaryTitle)}
          onClick={makePrimary}
          data-testid={`${testId}-primary-${n}`}
          className={cn(
            'flex h-9 flex-none items-center gap-1.25 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap',
            primary
              ? 'bg-foreground text-background border-foreground'
              : 'bg-card text-foreground-soft hover:bg-muted',
          )}
        >
          <span aria-hidden="true" className="text-body leading-none">
            {primary ? '★' : '☆'}
          </span>
          {t(primary ? K.primary : K.setPrimary)}
        </button>
        <WhatsAppToggle
          on={row.whatsapp}
          onToggle={() =>
            setPhones(
              value.phones.map((entry, at) =>
                at === index ? { ...entry, whatsapp: !entry.whatsapp } : entry,
              ),
            )
          }
          testId={`${testId}-whatsapp-${n}`}
        />
        {value.phones.length > 1 ? (
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label={t(K.removeNumber)}
            title={t(K.removeNumber)}
            onClick={() => setPhones(value.phones.filter((_, at) => at !== index))}
            data-testid={`${testId}-remove-number-${n}`}
            className={REMOVE_BUTTON}
          >
            <X aria-hidden="true" className="size-3.5" />
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** The Instagram rows (H:1976–1978): "@handle" ≤ 30, "×" on each, "+ Add handle". */
function HandleRows({ value, onChange, problems, testId }: ContactStepProps) {
  const { t } = useTranslation(CONTACT_EDITOR_NS);
  const { t: tApp } = useTranslation(APP_NS);
  const labelId = useId();
  const setHandles = (instagram: ContactEditorValue['instagram']) =>
    onChange({ ...value, instagram });
  const remove = (index: number) => {
    const handle = value.instagram[index]?.handle.trim();
    const removed = setHandles(value.instagram.filter((_, at) => at !== index));
    if (removed && handle) notify.success(t(K.handleRemoved, { handle }));
  };
  return (
    <fieldset aria-labelledby={labelId} className="flex min-w-0 flex-col gap-1.5">
      <span id={labelId} className="text-muted-foreground-strong text-xs font-medium">
        {tApp(APP_KEYS.channels.instagram)}
      </span>
      {ordinalsOf(value.instagram).map((n) => {
        const index = n - 1;
        const handle = value.instagram[index]?.handle ?? '';
        const errorId = problems?.handles[index] ? `${labelId}-${n}-error` : undefined;
        return (
          <div key={n} className="flex flex-wrap items-center gap-1.5">
            <DrawerInput
              capitalize={false}
              value={handle}
              maxLength={CONTACT_HANDLE_MAX}
              placeholder={t(K.handlePlaceholder)}
              aria-label={t(K.handleAria, { n: index + 1 })}
              aria-invalid={errorId ? true : undefined}
              aria-describedby={errorId}
              onChange={(event) =>
                setHandles(
                  value.instagram.map((entry, at) =>
                    at === index ? { ...entry, handle: event.target.value } : entry,
                  ),
                )
              }
              data-testid={`${testId}-handle-${index + 1}`}
              className="min-w-0 flex-1"
            />
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label={t(K.removeHandle)}
              title={t(K.removeHandleTitle)}
              onClick={() => remove(index)}
              className={REMOVE_BUTTON}
            >
              <X aria-hidden="true" className="size-3.5" />
            </Button>
            {errorId ? (
              <ProblemLine id={errorId} className="basis-full">
                {t(K.handleEmptied)}
              </ProblemLine>
            ) : null}
          </div>
        );
      })}
      {problems?.tooManyHandles ? (
        <ProblemLine ofList>{t(K.handlesMax, { max: CONTACT_REACH_MAX })}</ProblemLine>
      ) : null}
      {value.instagram.length < CONTACT_REACH_MAX ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setHandles([...value.instagram, { handle: '' }])}
          data-testid={`${testId}-add-handle`}
          className={ADD_BUTTON}
        >
          {t(K.addHandle)}
        </Button>
      ) : null}
    </fieldset>
  );
}

/** "Linked to <name> · <kind> · channels and preferences reused" with Undo (H:1981). */
export interface ContactLinkedNotice {
  text: string;
  onUndo: () => void;
}

/**
 * Step 1, "Identity & reach" (`leads.md:96–100`, H:1968–1982): the ID chip,
 * Name, the mobile rows with "+ Add number" and "+ Instagram", the default
 * channel, the Instagram rows, and the linked notice when the contact came from
 * an existing record.
 */
export function ContactIdentityFields({
  value,
  onChange,
  recordId,
  linked,
  problems,
  others,
  testId,
  ...focus
}: ContactStepProps &
  ContactStepFocus & {
    recordId: string | null;
    linked?: ContactLinkedNotice;
    /** What someone else saved in the fields changed here too. */
    others: ContactOtherValues;
  }) {
  const { t } = useTranslation(CONTACT_EDITOR_NS);
  const { t: tApp } = useTranslation(APP_NS);
  const { t: tErrors } = useTranslation(ERRORS_NS);
  const nameId = useId();
  const lastNameId = useId();
  const mobilesId = useId();
  const channelId = useId();
  const rootRef = useProblemFocus(focus);
  const otherWords = useOtherWords(others);
  const otherId = useId();
  const nameProblem = problems?.firstName ? t(K.problems.firstName) : undefined;
  return (
    <>
      <div ref={rootRef} className="flex flex-col gap-3 rounded-lg border p-3">
        <ContactIdRow recordId={recordId} testId={testId} />
        <div className="grid grid-cols-2 gap-2 max-sm:grid-cols-1">
          <DrawerField
            label={t(K.firstName)}
            htmlFor={nameId}
            required
            error={nameProblem}
          >
            <DrawerInput
              id={nameId}
              value={value.firstName}
              maxLength={CONTACT_NAME_MAX}
              placeholder={t(K.firstNamePlaceholder)}
              autoComplete="off"
              onChange={(event) => onChange({ ...value, firstName: event.target.value })}
              required
              aria-required="true"
              aria-invalid={nameProblem ? true : undefined}
              aria-describedby={describedBy(
                nameProblem ? drawerFieldErrorId(nameId) : false,
                otherWords.firstName ? `${otherId}-first` : false,
              )}
              data-testid={`${testId}-first-name`}
            />
            <OtherLine id={`${otherId}-first`}>{otherWords.firstName}</OtherLine>
          </DrawerField>
          <DrawerField label={t(K.lastName)} htmlFor={lastNameId}>
            <DrawerInput
              id={lastNameId}
              value={value.lastName}
              maxLength={CONTACT_NAME_MAX}
              placeholder={t(K.lastNamePlaceholder)}
              autoComplete="off"
              onChange={(event) => onChange({ ...value, lastName: event.target.value })}
              aria-describedby={otherWords.lastName ? `${otherId}-last` : undefined}
              data-testid={`${testId}-last-name`}
            />
            <OtherLine id={`${otherId}-last`}>{otherWords.lastName}</OtherLine>
          </DrawerField>
        </div>
        <fieldset aria-labelledby={mobilesId} className="flex min-w-0 flex-col gap-1.5">
          <span
            id={mobilesId}
            className="text-muted-foreground-strong text-xs font-medium"
          >
            {t(K.mobiles)}
          </span>
          {ordinalsOf(value.phones).map((n) => (
            <PhoneRow
              key={n}
              value={value}
              index={n - 1}
              onChange={onChange}
              problems={problems}
              other={n === 1 ? otherWords.primary : undefined}
              testId={testId}
            />
          ))}
          {problems?.tooManyPhones ? (
            <ProblemLine ofList>
              {t(K.numbersMax, { max: CONTACT_REACH_MAX })}
            </ProblemLine>
          ) : null}
          <div className="flex flex-wrap gap-1.5">
            {value.phones.length < CONTACT_REACH_MAX ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  onChange({
                    ...value,
                    phones: [...value.phones, { digits: '', whatsapp: true }],
                  })
                }
                data-testid={`${testId}-add-number`}
                className={ADD_BUTTON}
              >
                {t(K.addNumber)}
              </Button>
            ) : null}
            {value.instagram.length === 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onChange({ ...value, instagram: [{ handle: '' }] })}
                data-testid={`${testId}-add-instagram`}
                className={cn(
                  ADD_BUTTON,
                  'hover:text-tone-blush-foreground text-xs',
                  TONE_CLASSES.blush.ink,
                )}
              >
                <InstagramMark aria-hidden="true" className="size-3" />
                {t(K.addInstagram)}
              </Button>
            ) : null}
          </div>
        </fieldset>
        <div className="flex flex-col gap-1.5">
          <span
            id={channelId}
            className="text-muted-foreground-strong text-xs font-medium"
          >
            {t(K.defaultChannel)}{' '}
            <span className="text-muted-foreground font-normal">
              {t(K.defaultChannelHint)}
            </span>
          </span>
          <DrawerChips
            variant="button"
            label={t(K.defaultChannel)}
            options={CONTACT_CHANNELS.map((channel) => ({
              value: channel,
              label: tApp(APP_KEYS.channels[channel]),
              tone: CONTACT_CHANNEL_STYLES[channel].tone,
              icon: CONTACT_CHANNEL_STYLES[channel].icon,
            }))}
            value={value.defaultChannel}
            onChange={(channel) => {
              if (channel) onChange({ ...value, defaultChannel: channel });
            }}
            describedBy={otherWords.defaultChannel ? `${otherId}-channel` : undefined}
            testId={`${testId}-channel`}
          />
          <OtherLine id={`${otherId}-channel`}>{otherWords.defaultChannel}</OtherLine>
        </div>
        {value.instagram.length > 0 ? (
          <HandleRows
            value={value}
            onChange={onChange}
            problems={problems}
            testId={testId}
          />
        ) : null}
      </div>
      {linked ? (
        <div
          data-testid={`${testId}-linked`}
          className={cn(
            'text-detail flex items-center gap-2.5 rounded-lg border px-3 py-2.25',
            TONE_CLASSES.sage.surface,
            TONE_CLASSES.sage.border,
          )}
        >
          <span className="min-w-0 flex-1">{linked.text}</span>
          <button
            type="button"
            onClick={linked.onUndo}
            className="text-xs underline underline-offset-2"
          >
            {tErrors(ERRORS_KEYS.toast.undo)}
          </button>
        </div>
      ) : null}
    </>
  );
}

/** The custom field opens on its button's press: focus follows it there. */
function focusOnMount(node: HTMLInputElement | null) {
  node?.focus();
}

/** "+ Custom" as the editor holds it, so folding the step or pressing Done finds it. */
export interface CustomPreferenceBox {
  /** What is typed; `null` while the box is closed. */
  text: string | null;
  /** Why the words — or a thirteenth choice — were refused. */
  problem: CustomPreferenceProblem | null;
}

/** A composition's end and a key within this many ms are one press. */
const SAME_PRESS_MS = 100;

/**
 * Step 2, "Contact preferences" (`leads.md:101`, H:1982): the twelve presets
 * and the custom ones as outline chips, then "+ Custom" — a 28px field ("Type a
 * preference") that adds its words whole on Enter, blur or Done, a preference already
 * there only once. Words it cannot keep stay in it, with the reason underneath; so does a
 * thirteenth preference, typed or picked. Esc leaves it (the editor's Esc waits while the
 * field `boxId` has the focus).
 */
export function ContactPreferenceFields({
  value,
  onChange,
  box,
  boxId,
  onBoxChange,
  onCommit,
  problems,
  testId,
  ...focus
}: ContactStepProps &
  ContactStepFocus & {
    box: CustomPreferenceBox;
    boxId: string;
    onBoxChange: (box: CustomPreferenceBox) => void;
    /** Adds the words in the box, or says why not. */
    onCommit: () => void;
  }) {
  const { t } = useTranslation(CONTACT_EDITOR_NS);
  const labelId = useId();
  const rootRef = useProblemFocus(focus);
  /** When an input method last ended its composition in the box. */
  const composedAt = useRef(Number.NEGATIVE_INFINITY);
  const customs = value.preferences.filter(
    (preference) => !isPresetPreference(preference),
  );
  const options = [
    ...CONTACT_PREFERENCE_PRESETS.map((preset) => ({
      value: preset as string,
      label: t(K.preferences[preset]),
    })),
    ...customs.map((custom) => ({ value: custom, label: customPreferenceLabel(custom) })),
  ];
  const picks = options
    .filter((option) => value.preferences.includes(option.value))
    .map((option) => option.value);
  const problem = box.problem ?? (problems?.tooManyPreferences ? 'max' : null);
  const boxProblem = box.text !== null && box.problem !== null;
  const errorId = `${boxId}-error`;

  const pick = (next: string[]) => {
    const oneMore = next.length > value.preferences.length;
    if (oneMore && next.length > CONTACT_PREFERENCE_TAGS_MAX) {
      onBoxChange({ ...box, problem: 'max' });
      return;
    }
    onBoxChange({ ...box, problem: null });
    onChange({ ...value, preferences: next });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // An input method's own Enter and Esc end its composition, nothing else. Safari ends the
    // composition first and sends the same key press right after, no longer marked (its engine
    // alone has `GestureEvent`); on Android that next Enter is a press of its own.
    const samePress =
      'GestureEvent' in globalThis &&
      Math.abs(event.timeStamp - composedAt.current) < SAME_PRESS_MS;
    if (event.nativeEvent.isComposing || samePress) return;
    // ⌘ / Ctrl Enter is the drawer's: it presses Done, which adds the words first.
    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      onCommit();
    } else if (event.key === 'Escape') {
      onBoxChange({ text: null, problem: null });
    }
  };

  return (
    <div ref={rootRef} className="flex flex-col gap-1.5">
      <span id={labelId} className="text-muted-foreground-strong text-xs font-medium">
        {t(K.steps.preferences)}
      </span>
      <DrawerChips
        multiple
        variant="outline"
        label={t(K.steps.preferences)}
        options={options}
        value={picks}
        // Kept picks in the chips' order; a custom one dropped is gone.
        onChange={pick}
        testId={`${testId}-preferences`}
        className="gap-1.25"
        trailing={
          box.text === null ? (
            <button
              type="button"
              data-slot="pill"
              onClick={() => onBoxChange({ text: '', problem: null })}
              data-testid={`${testId}-custom`}
              className="bg-card text-foreground-soft hover:bg-muted border-disabled h-6 rounded-full border border-dashed px-2.5 text-xs font-medium whitespace-nowrap"
            >
              {t(K.custom)}
            </button>
          ) : (
            <input
              ref={focusOnMount}
              id={boxId}
              value={box.text}
              // No `maxLength`: the browser would cut a longer paste without a word.
              onChange={(event) =>
                onBoxChange({ text: event.target.value, problem: null })
              }
              onCompositionEnd={(event) => {
                composedAt.current = event.timeStamp;
              }}
              onKeyDown={onKeyDown}
              onBlur={onCommit}
              placeholder={t(K.customPlaceholder)}
              aria-label={t(K.customAria)}
              aria-invalid={boxProblem || undefined}
              aria-describedby={boxProblem ? errorId : undefined}
              data-testid={`${testId}-custom-input`}
              data-slot="pill"
              className="border-foreground bg-card placeholder:text-muted-foreground aria-invalid:border-destructive h-7 w-40 rounded-full border px-2.75 text-xs outline-none"
            />
          )
        }
      />
      {problem ? (
        <ProblemLine id={errorId} ofList={!boxProblem}>
          {t(K.preferenceProblems[problem], preferenceLimits(problem))}
        </ProblemLine>
      ) : null}
    </div>
  );
}
