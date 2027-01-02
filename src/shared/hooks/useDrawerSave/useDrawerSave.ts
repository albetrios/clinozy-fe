import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FieldPath, FieldValues, UseFormReturn } from 'react-hook-form';

import { mapApiError } from '@/shared/errors/errorHandler.ts';
import { type HttpError, isHttpError } from '@/shared/errors/HttpError.ts';
import { mapValidationErrors } from '@/shared/errors/map-validation-errors.ts';
import { useSaveAttempt } from '@/shared/hooks/useSaveAttempt/index.ts';
import { notify } from '@/shared/notify/index.ts';

/** A rule the form breaks before anything is sent: the fields it names and its toast. */
export interface DrawerSaveProblem<TValues extends FieldValues> {
  fields: readonly FieldPath<TValues>[];
  message: string;
}

/** Options of {@link useDrawerSave}. */
export interface UseDrawerSaveOptions<TValues extends FieldValues, TOutcome> {
  form: UseFormReturn<TValues>;
  /** The form's fields in the drawer's order — a server error opens the first one it names. */
  fieldOrder: readonly FieldPath<TValues>[];
  /** The contract's names the form spells differently (`followUpAt` → `followUpDate`). */
  serverFields?: Readonly<Record<string, FieldPath<TValues>>>;
  /**
   * What the form itself does not hold (a row typed in a step of its own) and is not ready: `true`
   * holds the save back, having said why. Asked first, and again by the toast's Retry. With
   * nothing to ask it answers `false` at once, so "Saving…" holds the exits from the press on.
   * While an answer it promises is awaited, `isHolding` is true — a screen shows it as "Saving…",
   * every exit held — a second press is that same save, and a drawer gone meanwhile sends nothing.
   */
  holdBack?: () => boolean | Promise<boolean>;
  /** The screen's own words for a field the server refused, in place of the server's; none keeps them. */
  refusedWords?: (field: FieldPath<TValues>) => string | undefined;
  /** The client rules, checked before the write; `null` lets it through. */
  check?: (values: TValues) => DrawerSaveProblem<TValues> | null;
  /**
   * A question once the rules hold ("Is this right?" on a date already past). `true` when the
   * screen has asked: nothing is sent until it calls `go`, which saves the form as it is then.
   */
  ask?: (values: TValues, go: () => void) => boolean;
  /**
   * The server refused with a conflict (409, e.g. a taken name or mobile): the
   * screen shows it its own way. Without it a conflict reads as any refusal.
   */
  onConflict?: (error: HttpError) => void;
  /**
   * The record changed since the drawer loaded it (`409 record_changed`, sent when the save
   * carries `expected_updated_at`): load it again. Given, the failure toast offers "Reload".
   */
  onStale?: () => void;
  /** Open the step that holds a field — the one a check or the server named. */
  onField: (field: FieldPath<TValues>) => void;
  /** The write itself: create or update, and whatever follows it. */
  write: (another: boolean) => Promise<TOutcome>;
  /** The write went through; `another` when it was "Save & add another". */
  onDone: (outcome: TOutcome, another: boolean) => void;
  /** The drawer stays open on this outcome (a part of the save was refused): it can save again. */
  staysOpen?: (outcome: TOutcome) => boolean;
  /** The failed save's toast id — one per drawer, so a second failure replaces it. */
  toastId: string;
}

/**
 * A record drawer's save and its outcomes (KICKOFF §6.0 States, §3.5 Footer).
 * The screen's client rules run first: a broken one outlines its fields, opens
 * the first one's step and toasts. A question the screen has (`ask`) comes next. Then the write,
 * with "Saving…" holding
 * every exit. A `validation` error outlines its fields, opens the first one's
 * step and toasts its message; a stale save (`record_changed`) toasts in our words with "Reload"
 * (`onStale`); a `conflict` goes to the screen; another
 * refusal toasts the server's reason. A server failure or no internet keeps the
 * draft with "Not saved · your changes are kept", an answer that never came with
 * "Not sure it was saved"; both offer "Retry save" and a toast whose "Retry" saves
 * the form as it is now ({@link useSaveAttempt}: one save at a time, and no old
 * Retry outlives a newer save or the drawer). On success the state stays "saving":
 * the drawer closes on the outcome, and nothing may leave first — unless `staysOpen` says it does not.
 */
export function useDrawerSave<TValues extends FieldValues, TOutcome>({
  form,
  fieldOrder,
  serverFields = {},
  refusedWords,
  holdBack,
  check,
  ask,
  onConflict,
  onStale,
  onField,
  write,
  onDone,
  staysOpen,
  toastId,
}: UseDrawerSaveOptions<TValues, TOutcome>) {
  const { saveState, begin, done, fail } = useSaveAttempt(toastId);
  /** A promised `holdBack` answer is awaited: nothing is sent yet, and the press counts. */
  const [isHolding, setIsHolding] = useState(false);
  const holding = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** `holdBack`'s answer — `true` too when the drawer went while it was awaited. */
  const heldBack = (): boolean | Promise<boolean> => {
    const held = holdBack?.() ?? false;
    if (typeof held === 'boolean') return held;
    holding.current = true;
    setIsHolding(true);
    return held
      .then((answer) => answer || !mounted.current)
      .finally(() => {
        holding.current = false;
        if (mounted.current) setIsHolding(false);
      });
  };

  const refused = (error: unknown) => {
    if (onConflict && isHttpError(error) && error.status === 409) {
      onConflict(error);
      return;
    }
    const named: string[] = [];
    mapValidationErrors<TValues>(error, (name, option) => {
      const field = serverFields[name] ?? (name as FieldPath<TValues>);
      const message = refusedWords?.(field) ?? option.message;
      form.setError(field, { ...option, message });
      named.push(field);
    });
    // A nested name belongs to its field (`parameters.fluence` to `parameters`): that field's
    // step opens, and the toast says what the server said about the nested one.
    const within = (name: string, field: string) =>
      name === field || name.startsWith(`${field}.`);
    const first = fieldOrder.find((field) => named.some((name) => within(name, field)));
    if (first) onField(first);
    const firstNamed = first ? named.find((name) => within(name, first)) : undefined;
    const message = firstNamed
      ? form.getFieldState(firstNamed as FieldPath<TValues>).error?.message
      : undefined;
    notify.error(message ?? mapApiError(error));
  };

  /** A client rule the form breaks: its fields outlined, the first one's step opened, toasted. */
  const broken = (): boolean => {
    const problem = check?.(form.getValues());
    if (!problem) return false;
    for (const field of problem.fields) {
      form.setError(field, { type: 'client', message: problem.message });
    }
    const [first] = problem.fields;
    if (first) onField(first);
    notify.warning(problem.message);
    return true;
  };

  const run = async (another: boolean, answered: boolean): Promise<void> => {
    // A second press while a first one waits on `holdBack` is that same save.
    if (holding.current || !mounted.current) return;
    const held = heldBack();
    if (held !== false && (await held)) return;
    // The drawer went while it was held: nothing is sent.
    if (!mounted.current) return;
    if (broken()) return;
    const go = () => void latestRun.current(another, true);
    if (!answered && ask?.(form.getValues(), go)) return;
    if (!begin()) return;
    form.clearErrors();
    try {
      const outcome = await write(another);
      done({
        staysOpen: staysOpen?.(outcome) ?? false,
        run: () => onDone(outcome, another),
      });
    } catch (error) {
      const said = fail(error, {
        retry: () => void latestRun.current(another, false),
        onStale,
      });
      if (!said) refused(error);
    }
  };
  // The toast's Retry runs the form as it is now, not as it was when the save failed.
  const latestRun = useRef(run);
  useLayoutEffect(() => {
    latestRun.current = run;
  });

  return { saveState, isHolding, save: (another = false) => run(another, false) };
}
