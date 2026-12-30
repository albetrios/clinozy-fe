import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useForm, type UseFormReturn, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils.ts';
import { SECTION_TONES } from '@/shared/app/app-tones.ts';
import { type PillTone, TonePill } from '@/shared/components/Cells/index.ts';
import { DrawerChips, DrawerNumberInput } from '@/shared/components/DrawerField/index.ts';
import { RecordDrawer } from '@/shared/components/RecordDrawer/index.ts';
import { RetryError } from '@/shared/components/RetryError/index.ts';
import { SkeletonRows } from '@/shared/components/SkeletonRows/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { apiErrorReason, notifyError } from '@/shared/errors/errorHandler.ts';
import { type HttpError, isHttpError } from '@/shared/errors/HttpError.ts';
import { type LoadFailure, queryFailure } from '@/shared/errors/load-failure.ts';
import { useDrawerSave } from '@/shared/hooks/useDrawerSave/index.ts';
import { useDrawerSession } from '@/shared/hooks/useDrawerSession/index.ts';
import { notify } from '@/shared/notify/index.ts';

import { useStockItemCatalogue } from '../../hooks/useStockLists/index.ts';
import { useStockWords } from '../../hooks/useStockWords/index.ts';
import { useSaveStockCount } from '../../hooks/useStockWrites/index.ts';
import type { StockCountResult, StockItemRow } from '../../stock-contracts.ts';
import {
  STOCK_DRAWER_KEYS,
  STOCK_DRAWER_TEST_IDS,
  STOCK_DRAWERS_NS,
} from '../../stock-drawers.constants.ts';
import type { StockCountInput } from '../../stock-records-contracts.ts';
import {
  balanceMilli,
  balanceText,
  countedMilliOf,
  fromMilli,
  isBalance,
  measuredQuantity,
  STOCK_CATEGORY_TONES,
  STOCK_QUANTITY_DIGITS,
} from '../../stock-units.ts';
import { StockStillCounted } from '../StockStillCounted/index.ts';

const K = STOCK_DRAWER_KEYS.check;

/** The count grid: 840px (`clinic-stock.md:268`). */
const CONTENT_PROFILE = { fieldCount: 1, hasItems: true } as const;

/*
 * The count table is an ARIA table on grid `div`s: every row is a CSS grid (a
 * 2 × 2 card on a phone), and native `<table>` parts lose their table
 * semantics once their `display` is changed — so the `NOSONAR(S6819)` marks on
 * `role="table"`, `row`, `columnheader` and `cell` below are deliberate.
 */

/** The grid from `md` (`clinic-stock.md:78`); a phone's 2 × 2 card below it (`:84`). */
const ROW_GRID =
  'grid items-center gap-x-3 px-(--drawer-pad-x) py-2 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(150px,190px)_minmax(96px,130px)] max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-x-2.5 max-md:gap-y-2 max-md:py-3';

/**
 * One row's count: a figure as typed, with the stock on the screen when it was — or "Same as
 * system" (✓, "Fill rest as matching"), which follows the system's figure and never changes it.
 */
type CountEntry =
  | { kind: 'typed'; text: string; seenMilli: number; seenVersion: number }
  | { kind: 'same' };

/** The form: what was counted, by item id. */
interface CountFormValues {
  counts: Record<string, CountEntry | undefined>;
}

/** The most lines one check takes (`POST /app/stock-counts`). */
const COUNT_LINES_MAX = 500;

/** The category chip on: "All items" or one category. */
type CategoryFilter = 'all' | StockItemRow['category'];

/** What a row's count says of the item as the system has it now. */
interface ReadCount {
  /** In units ×1000; the item's own balance when the figure on screen is that. `null`: not counted. */
  counted: number | null;
  /** Typed against another stock than the one there now: nobody can tell what it is worth. */
  moved: boolean;
}

function readCount(item: StockItemRow, entry: CountEntry | undefined): ReadCount {
  if (entry?.kind === 'same') return { counted: item.qtyMilli, moved: false };
  if (!entry || entry.text === '') return { counted: null, moved: false };
  const typed = countedMilliOf(entry.text);
  return {
    counted: isBalance(typed, item) ? item.qtyMilli : typed,
    // The version, not the figure: a use and a receipt that cancel out moved it too
    moved: entry.seenVersion !== item.qtyVersion,
  };
}

/** Where the counts stand: how many rows are counted, which items change, which to count again. */
function tallyOf(items: readonly StockItemRow[], counts: CountFormValues['counts']) {
  const read = items.map((item) => ({ item, ...readCount(item, counts[item.id]) }));
  return {
    counted: read.filter((row) => row.counted !== null).length,
    changed: read.filter(
      (row) => row.counted !== null && !row.moved && row.counted !== row.item.qtyMilli,
    ),
    moved: read.filter((row) => row.moved),
  };
}

/**
 * The lines a save sends: every typed count with the stock it was typed against, a matching one
 * too, so the server finds a difference this list does not show yet. "Same as system" is no count.
 */
function countLines(
  items: readonly StockItemRow[],
  counts: CountFormValues['counts'],
): StockCountInput['lines'] {
  const lines = items.flatMap((item) => {
    const entry = counts[item.id];
    const { counted } = readCount(item, entry);
    if (entry?.kind !== 'typed' || counted === null) return [];
    const matches = counted === item.qtyMilli;
    return [
      {
        itemId: item.id,
        countedMilli: matches ? balanceMilli('unit', item) : counted,
        seenVersion: entry.seenVersion,
        matches,
      },
    ];
  });
  // Past the most one check takes, only what differs has to go
  const sent = lines.length > COUNT_LINES_MAX ? lines.filter((l) => !l.matches) : lines;
  return sent.map(({ itemId, countedMilli, seenVersion }) => ({
    itemId,
    countedMilli,
    seenVersion,
  }));
}

/** A row's pill: "Not counted", "Matches", the difference — or "Count again". */
function usePill(
  item: StockItemRow,
  { counted, moved }: ReadCount,
): { label: string; tone: PillTone } {
  const { t } = useTranslation(STOCK_DRAWERS_NS);
  const words = useStockWords();
  if (counted === null) return { label: t(K.notCounted), tone: 'neutral' };
  if (moved) return { label: t(K.countAgain), tone: 'butter' };
  const diff = counted - item.qtyMilli;
  if (diff === 0) return { label: t(K.matches), tone: 'sage' };
  return {
    label: `${diff > 0 ? '+' : '−'}${words.units(item, Math.abs(diff))}`,
    tone: diff > 0 ? 'sky' : 'blush',
  };
}

/** One item's row: what the system holds, what was counted, the difference (`clinic-stock.md:77`). */
function CountRow({
  item,
  form,
  testId,
}: {
  item: StockItemRow;
  form: UseFormReturn<CountFormValues>;
  testId: string;
}) {
  const { t } = useTranslation(STOCK_DRAWERS_NS);
  const words = useStockWords();
  const entry = useWatch({ control: form.control, name: `counts.${item.id}` });
  const { counted, moved } = readCount(item, entry);
  const text = entry?.kind === 'typed' ? entry.text : '';
  const countBox = useRef<HTMLInputElement>(null);
  /** ✓ starts the box over: a figure it was refusing goes, even when the count stays the same. */
  const [matched, setMatched] = useState(0);
  const system = words.quantity(item, item.qtyMilli);
  const setEntry = (next: CountEntry) =>
    form.setValue(`counts.${item.id}`, next, { shouldDirty: true });
  /** A figure typed now is typed against the stock the row shows now. */
  const setCount = (value: string) =>
    setEntry({
      kind: 'typed',
      text: value,
      seenMilli: balanceMilli('unit', item),
      seenVersion: item.qtyVersion,
    });

  const pill = usePill(item, readCount(item, entry));
  const contents = counted === null ? null : measuredQuantity(counted, item.sizePerUnit);
  const measured =
    contents !== null && item.measureUnit
      ? t(K.measured, {
          quantity: words.amount(contents, words.measure(item.measureUnit)),
        })
      : null;

  return (
    <div // NOSONAR(S6819): grid ARIA table, see the note above ROW_GRID
      role="row"
      tabIndex={-1}
      className={cn(ROW_GRID, 'border-b')}
      data-testid={`${testId}-row`}
    >
      <div // NOSONAR(S6819): grid ARIA table, see the note above ROW_GRID
        role="cell"
        className="flex min-w-0 flex-col"
      >
        <span className="text-body truncate font-medium">{item.name}</span>
        <span className="text-caption text-muted-foreground truncate">
          {words.category(item.category).label}
        </span>
      </div>
      <div // NOSONAR(S6819): grid ARIA table, see the note above ROW_GRID
        role="cell"
        className="text-detail text-muted-foreground-strong max-md:text-end"
      >
        <span className="md:hidden">{t(K.inSystem, { quantity: system })}</span>
        <span className="max-md:hidden">{system}</span>
      </div>
      <div // NOSONAR(S6819): grid ARIA table, see the note above ROW_GRID
        role="cell"
        className="flex min-w-0 flex-col gap-0.5"
      >
        <div className="flex flex-wrap items-center gap-1.5 *:[[role=alert]]:order-last">
          <DrawerNumberInput
            decimals={3}
            digits={STOCK_QUANTITY_DIGITS}
            aria-label={t(K.countedLabel, { name: item.name })}
            placeholder={words.figure(fromMilli(item.qtyMilli))}
            value={entry?.kind === 'same' ? balanceText(item) : text}
            onValueChange={setCount}
            suffix={words.unit(item.unit)}
            className="h-8 min-w-0 flex-1 max-md:h-10"
            inputClassName="text-body px-2 text-end font-medium"
            key={matched}
            ref={countBox}
            data-item-id={item.id}
            data-testid={`${testId}-count`}
          />
          <Button
            type="button"
            variant="outline"
            aria-label={t(K.same)}
            title={t(K.same)}
            onClick={() => {
              setEntry({ kind: 'same' });
              setMatched((times) => times + 1);
            }}
            className="size-8 shrink-0 rounded-lg p-0 text-sm max-md:size-10"
            data-testid={`${testId}-same`}
          >
            ✓
          </Button>
        </div>
        {measured ? (
          <span className="text-micro text-muted-foreground tabular-nums">
            {measured}
          </span>
        ) : null}
        {moved && entry?.kind === 'typed' && counted !== null ? (
          <StockStillCounted
            item={item}
            seenMilli={entry.seenMilli}
            counted={words.units(item, counted)}
            onConfirm={() => {
              setCount(text);
              countBox.current?.focus();
            }}
            testId={`${testId}-still`}
          />
        ) : null}
      </div>
      <div // NOSONAR(S6819): grid ARIA table, see the note above ROW_GRID
        role="cell"
        className="flex justify-end"
      >
        <TonePill tone={pill.tone} data-testid={`${testId}-difference`}>
          <span className="tabular-nums">{pill.label}</span>
        </TonePill>
      </div>
    </div>
  );
}

/** Where the item list stands: read, still loading (or failed), or read with nothing in it. */
type CatalogueState = 'ready' | 'pending' | 'empty';

/** The count list's place while it cannot show rows: bars, the failure with "Try again", or the empty line. */
function CountListState({
  state,
  failure,
  testId,
}: {
  state: Exclude<CatalogueState, 'ready'>;
  failure: LoadFailure | null;
  testId: string;
}) {
  const { t } = useTranslation(STOCK_DRAWERS_NS);
  if (failure) return <RetryError {...failure} />;
  if (state === 'pending') {
    return (
      <SkeletonRows rows={4} label={t(K.title)} rowClassName="px-(--drawer-pad-x) py-3" />
    );
  }
  return (
    <p
      className="text-detail text-muted-foreground px-(--drawer-pad-x) py-8 text-center"
      data-testid={`${testId}-empty`}
    >
      {t(K.empty)}
    </p>
  );
}

/** One opening of Stock check: the counts, the category on and the save. */
function CheckSession({
  open,
  onClose,
  items,
  catalogue,
  failure,
  readAgain,
  testId,
}: {
  open: boolean;
  onClose: () => void;
  items: readonly StockItemRow[];
  catalogue: CatalogueState;
  failure: LoadFailure | null;
  /** Read the items now — after a refusal, so the rows say what changed. */
  readAgain: () => Promise<readonly StockItemRow[] | undefined>;
  testId: string;
}) {
  const { t } = useTranslation(STOCK_DRAWERS_NS);
  const words = useStockWords();
  const [category, setCategory] = useState<CategoryFilter>('all');
  const form = useForm<CountFormValues>({ defaultValues: { counts: {} } });
  const counts = useWatch({ control: form.control, name: 'counts' }) ?? {};
  const shown = items.filter((item) => category === 'all' || item.category === category);
  const { counted, changed, moved } = tallyOf(items, counts);
  /** "The stock changed since you counted …" with the rows to count again. */
  const changedSince = (rows: readonly { item: StockItemRow }[]) =>
    t(K.changedSince, { names: rows.map(({ item }) => item.name).join(', ') });
  /** The items as a refusal's own read left them — the screen has them a moment later. */
  const reread = useRef(items);
  const list = useRef<HTMLDivElement>(null);
  /** Bring the first row to count again under the person's hands, whatever category is on. */
  const showFirst = ([first]: readonly { item: StockItemRow }[]) => {
    if (!first) return;
    flushSync(() => setCategory('all'));
    const box = list.current?.querySelector<HTMLInputElement>(
      `[data-item-id="${first.item.id}"]`,
    );
    box?.focus();
  };
  const saveCount = useSaveStockCount({ oneRecord: true, notifyOnError: false });

  const { saveState, save } = useDrawerSave<CountFormValues, StockCountResult>({
    form,
    fieldOrder: ['counts'],
    serverFields: { lines: 'counts' },
    toastId: 'stock-check-save-failed',
    onField: () => undefined,
    check: (current) => {
      const again = tallyOf(items, current.counts).moved;
      if (again.length === 0) return null;
      showFirst(again);
      return { fields: [], message: changedSince(again) };
    },
    onConflict: (error: HttpError) => {
      const again = tallyOf(reread.current, form.getValues('counts')).moved;
      if (apiErrorReason(error) === 'stock_changed' && again.length > 0) {
        showFirst(again);
        notify.error(changedSince(again));
      } else notifyError(error);
    },
    write: async () => {
      try {
        return await saveCount.mutateAsync({
          lines: countLines(items, form.getValues('counts')),
        });
      } catch (error) {
        // Refused: the stock moved, or an item was deleted. The rows show it before it is said.
        if (isHttpError(error) && (error.status === 400 || error.status === 409)) {
          reread.current = (await readAgain()) ?? items;
        }
        throw error;
      }
    },
    onDone: ({ changed: updated }) => {
      notify.success(t(K.saved, { count: updated }));
      onClose();
    },
  });

  let summary = t(K.nothing);
  if (changed.length > 0) summary = t(K.willChange, { count: changed.length });
  else if (moved.length > 0) summary = t(K.countAgain);

  /** "Fill rest as matching": every uncounted row of the category on, at its system figure. */
  const fillRest = () => {
    for (const item of shown) {
      if (readCount(item, counts[item.id]).counted === null) {
        form.setValue(`counts.${item.id}`, { kind: 'same' }, { shouldDirty: true });
      }
    }
  };

  return (
    <RecordDrawer
      open={open}
      onClose={onClose}
      title={t(K.title)}
      sub={t(K.sub)}
      hideSubOnPhone
      flushBody
      headerEnd={
        <span
          className="text-detail text-muted-foreground-strong tabular-nums"
          data-testid={`${testId}-counter`}
        >
          {t(K.counted, { counted, total: items.length })}
        </span>
      }
      content={CONTENT_PROFILE}
      tone={SECTION_TONES.stock}
      summary={summary}
      saveLabel={t(K.save)}
      onSave={() => void save()}
      saveState={saveState}
      // A row to count again keeps the save open: pressing it says which.
      saveDisabled={changed.length === 0 && moved.length === 0}
      // A count typed then cleared is no count: nothing would be lost.
      dirty={counted > 0}
      notSavedLabel={t(K.failed)}
      testId={testId}
    >
      <div ref={list} className="flex min-h-0 flex-col">
        <div className="border-b px-(--drawer-pad-x) py-3">
          <DrawerChips
            label={t(STOCK_DRAWER_KEYS.item.fields.category)}
            options={[
              { value: 'all' as const, label: t(K.allItems), tone: 'stone' as const },
              ...(Object.keys(STOCK_CATEGORY_TONES) as StockItemRow['category'][]).map(
                (value) => ({
                  value,
                  label: words.category(value).label,
                  tone: STOCK_CATEGORY_TONES[value],
                }),
              ),
            ]}
            value={category}
            onChange={(value) => setCategory(value ?? 'all')}
            // The chips wrap with "Fill rest as matching" pushed to the row's end (H:5298).
            trailing={
              <>
                <span aria-hidden="true" className="flex-1" />
                <Button
                  type="button"
                  variant="outline"
                  onClick={fillRest}
                  className="h-7 rounded-md px-2.5 text-xs"
                  data-testid={`${testId}-fill-rest`}
                >
                  {t(K.fillRest)}
                </Button>
              </>
            }
            className="gap-2"
            testId={`${testId}-category`}
          />
        </div>
        {catalogue === 'ready' ? null : (
          <CountListState state={catalogue} failure={failure} testId={testId} />
        )}
        <div // NOSONAR(S6819): grid ARIA table, see the note above ROW_GRID
          role="table"
          aria-label={t(K.title)}
          hidden={catalogue !== 'ready'}
          className="flex flex-col"
        >
          <div // NOSONAR(S6819): grid ARIA table, see the note above ROW_GRID
            role="row"
            tabIndex={-1}
            className={cn(
              ROW_GRID,
              'bg-muted text-micro text-muted-foreground-strong sticky top-0 z-10 h-9 border-b py-0 font-semibold tracking-[0.04em] uppercase max-md:hidden',
            )}
          >
            <span // NOSONAR(S6819): grid ARIA table, see the note above ROW_GRID
              role="columnheader"
              tabIndex={-1}
            >
              {t(K.heads.item)}
            </span>
            <span // NOSONAR(S6819): grid ARIA table, see the note above ROW_GRID
              role="columnheader"
              tabIndex={-1}
            >
              {t(K.heads.inSystem)}
            </span>
            <span // NOSONAR(S6819): grid ARIA table, see the note above ROW_GRID
              role="columnheader"
              tabIndex={-1}
            >
              {t(K.heads.counted)}
            </span>
            <span // NOSONAR(S6819): grid ARIA table, see the note above ROW_GRID
              role="columnheader"
              tabIndex={-1}
              className="text-end"
            >
              {t(K.heads.difference)}
            </span>
          </div>
          {shown.map((item) => (
            <CountRow key={item.id} item={item} form={form} testId={testId} />
          ))}
        </div>
      </div>
    </RecordDrawer>
  );
}

/** Props of {@link StockCheckDrawer}. */
export interface StockCheckDrawerProps {
  open: boolean;
  onClose: () => void;
  testId?: string;
}

/** Where the item list stands, from its read. */
function catalogueState(items: readonly StockItemRow[] | undefined): CatalogueState {
  if (!items) return 'pending';
  return items.length > 0 ? 'ready' : 'empty';
}

/**
 * Stock check (KICKOFF §6.8; `clinic-stock.md:73–85, 159–172, 261–273`) — the
 * `items/check` route's drawer, 840px: "Type what is on the shelf. Only items
 * that differ are saved, each as an Adjust entry." with "2 of 10 counted" at
 * the header's end; the category chips ("All items" + the six) and "Fill rest
 * as matching"; then a row per item of the whole item list (every page of
 * `GET /app/stock-items`, latest first) — what the system holds, the counted
 * figure (✓ copies the system's, and the figure on screen matches it; "= 90 g" for an item with contents) and the
 * difference ("Not counted", "Matches", "+0.5 tube" sky, "−0.5 tube" blush), a
 * preview. The items are read when the check opens and every minute while it is open; a count typed
 * against a stock that moved since says "Count again", what it was then and "Still 9 piece" — the
 * same figure against the stock now — and holds the save, for nobody can tell whether the use came
 * before or after the counting (fix-stock-checks-and-typed-numbers). ✓ and "Fill rest as matching"
 * follow the system's figure and never change it. While the list loads, bars; a failed read says why in place, with "Try again".
 * Below `md` each item is a 2 × 2 card. "Save count" waits for a count that
 * differs and sends every typed one with the stock it was typed against (`POST
 * /app/stock-counts`; each that differs is an Adjust noted "Stock check"; a stock that moved is a
 * `409 stock_changed`, a deleted item a 400 with its name, and either reads the items again) — "Stock check saved · 1 item updated", the server's count; a
 * failed save keeps the counts ("Not saved · your counts are kept"), and leaving
 * with a count typed asks "Discard changes?".
 */
export function StockCheckDrawer({
  open,
  onClose,
  testId = STOCK_DRAWER_TEST_IDS.check,
}: StockCheckDrawerProps) {
  const { session } = useDrawerSession(open);
  const read = useStockItemCatalogue({ live: open });
  const readAgain = async () => (await read.refetch()).data;
  // The page may have read its items long ago: a check that opens now compares with now.
  const readOnOpen = useEffectEvent(() => void read.refetch({ cancelRefetch: false }));
  useEffect(() => {
    if (open) readOnOpen();
  }, [open]);
  return (
    <CheckSession
      key={session}
      open={open}
      onClose={onClose}
      items={read.data ?? []}
      catalogue={catalogueState(read.data)}
      failure={queryFailure(read)}
      readAgain={readAgain}
      testId={testId}
    />
  );
}
