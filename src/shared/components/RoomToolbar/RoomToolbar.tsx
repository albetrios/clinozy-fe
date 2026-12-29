import type { ReactNode } from 'react';

import { cn } from '@/lib/utils.ts';
import { DataTableSavedViews } from '@/shared/components/DataTableSavedViews/index.ts';

import { roomToolbarTestIds } from './room-toolbar.constants.ts';
import {
  type RoomFilterCopy,
  type RoomFilterFields,
  RoomFilters,
  useRoomFilters,
} from './RoomFilters/index.ts';
import { RoomPrimary, type RoomPrimaryProps } from './RoomPrimary/index.ts';
import { RoomSearch, type RoomSearchProps } from './RoomSearch/index.ts';

/** The phone rows (H:83–93; `_patterns.md:96`). */
type RoomToolbarLayout = 'default' | 'leads' | 'actions' | 'primary' | 'tasks';

/**
 * The search alone on row 1; row 2 the tabs, the Filters place pushed to the
 * inline end (H:83–88, H:45–49).
 */
const SEARCH_ROW_FIRST = {
  search: 'max-md:order-1 max-md:basis-full',
  filters: 'max-md:order-3',
  tabs: 'max-md:order-2 max-md:min-w-0 max-md:flex-1',
} as const;

/**
 * Search + Filters on row 1, a line break, then the tabs with a button at the
 * inline end; what follows starts a row of its own. The rows' 10px comes from
 * the later rows' top margin, so the break's empty line adds no gap.
 */
const TABS_ROW_SHARED = {
  search: 'max-md:order-1 max-md:flex-[1_1_180px]',
  filters: 'max-md:order-2',
  tabs: 'max-md:order-4 max-md:mt-2.5 max-md:min-w-0 max-md:flex-1',
  period: 'max-md:order-5 max-md:mt-2.5 max-md:basis-full',
  savedViews: 'max-md:order-5 max-md:mt-2.5',
} as const;

/** The period and the saved views on rows after the tabs. */
const LATER_ROWS = { period: 'max-md:order-4', savedViews: 'max-md:order-4' } as const;

/** Where each slot sits on a phone, per layout — row by row, through `order`. */
const PHONE_PLACEMENT = {
  // Row 1: search (grows, min 180px) + Filters 40px; row 2: the tabs' track across
  // the row (H:142); then saved views.
  default: {
    search: 'max-md:order-1 max-md:flex-[1_1_180px]',
    filters: 'max-md:order-2',
    tabs: 'max-md:order-3 max-md:basis-full max-md:[&_[data-room-tabs-track]]:w-full',
    actions: 'max-md:order-5',
    ...LATER_ROWS,
  },
  // Row 1: the search alone; row 2: the tabs at their width + a 36px Filters at
  // the inline end (H:83–88).
  leads: { ...SEARCH_ROW_FIRST, ...LATER_ROWS, actions: 'max-md:order-5' },
  // Row 2: the tabs, then the room's actions ("Day close", `payments.md:17`).
  actions: { ...TABS_ROW_SHARED, actions: 'max-md:order-4 max-md:mt-2.5' },
  // Row 2: the tabs, their track up to the primary itself (Appointments' Month).
  // The search gives way sooner, so a long "Filters" stays beside it at 320px.
  primary: {
    ...TABS_ROW_SHARED,
    search: 'max-md:order-1 max-md:flex-[1_1_140px]',
    tabs: `${TABS_ROW_SHARED.tabs} max-md:[&_[data-room-tabs-track]]:w-full`,
    actions: 'max-md:order-5 max-md:mt-2.5',
  },
  // Tasks (H:45–49, `tasks.md:17`): the search alone; the views + "All types"
  // at the inline end; then the actions (Mine · Everyone, Rules) on row 3.
  tasks: {
    ...SEARCH_ROW_FIRST,
    ...LATER_ROWS,
    actions: 'max-md:order-5 max-md:basis-full',
  },
} as const satisfies Record<RoomToolbarLayout, Record<string, string>>;

const NO_FILTERS: RoomFilterFields = {};

/** The toolbar's Filters: the room's filter fields and the copy of its options filters. */
export interface RoomToolbarFilters {
  /** The room's filters — the same object its `validateSearch` parses with. */
  fields: RoomFilterFields;
  /** Copy for the options filters, by field key. */
  copy: Readonly<Record<string, RoomFilterCopy>>;
  /** "Save as view" and the saved-views track (default on). */
  savedViews?: boolean;
}

/** Props for {@link RoomToolbar}. */
export interface RoomToolbarProps {
  /** The room's name: the h1. */
  title: string;
  /**
   * The room's table: prefixes the test ids, and keys its saved views and
   * Columns choice on this device.
   */
  tableId: string;
  /** The tab strip — `RoomTabs` (child routes) or `RoomViewTabs` (in-page views). */
  tabs?: ReactNode;
  /**
   * A period control right after the tabs (Appointments' "Today" + "‹ <period>
   * ›", H:1994): the tabs then keep their width and the free space follows
   * the period; on a phone it takes its own row under the tabs (H:54).
   */
  period?: ReactNode;
  /** The list search, writing the URL's `q` (its open width and key hint per room). */
  search?: Pick<RoomSearchProps, 'placeholder' | 'label' | 'width' | 'keyHint'>;
  /** The Filters popover and the saved views. */
  filters?: RoomToolbarFilters;
  /**
   * A room's own Filters in the Filters place, instead of `filters` — the
   * Appointments popover with its calendar (H:1999). It takes the Filters'
   * phone placement.
   */
  filtersSlot?: ReactNode;
  /** The Columns chooser — `DataTableColumnChooser` (hidden on a phone). */
  columns?: ReactNode;
  /** Room-specific buttons before the primary ("Day close"). */
  actions?: ReactNode;
  /**
   * The primary create action(s): in the toolbar from `md`, the floating "New"
   * below — or beside the tabs there, with the `primary` layout.
   */
  primary?: Omit<RoomPrimaryProps, 'testIdPrefix' | 'phone' | 'className'>;
  /**
   * The phone rows: `default` — search + Filters, then the tabs; `leads` —
   * the search alone, then the tabs + a 36px Filters (its h1 keeps 20px on a
   * tablet, `leads.md:17`); `actions` — search + Filters, then the tabs with
   * the room's `actions` beside them (Payments' "Day close"); `primary` — the
   * same rows with the primary beside the tabs instead of floating (a month
   * board, whose last week a floating pill would cover), the `default` rows
   * without one; `tasks` — the leads rows with the room's own filter in the
   * Filters place and the actions on a third row (`tasks.md:17`).
   */
  layout?: RoomToolbarLayout;
  className?: string;
}

/**
 * The room's h1: hidden on a phone, and set off from its views by a divider — a room without views
 * (Branches) has none. Leads keeps 20px at every width, 6px before the divider + 2px after
 * (H:1681); the Tasks h1 keeps 2px more before its views (H:2130).
 */
function toolbarTitleClassName({
  layout,
  divided,
}: {
  layout: RoomToolbarLayout;
  divided: boolean;
}) {
  return cn(
    'text-foreground flex-none font-semibold tracking-[-0.015em] whitespace-nowrap max-md:sr-only',
    divided && 'border-e',
    layout === 'leads' ? 'me-0.5 pe-1.5 text-xl' : 'pe-2.5 text-lg xl:text-xl',
    layout === 'tasks' && 'me-0.5',
    // After the size: a later font size would drop an earlier line height.
    'leading-[1.2]',
  );
}

/**
 * The tabs, a period control right after them, then the free space: with a
 * period the tabs keep their width (a tablet's at least 120px, H:142) and the
 * space follows the period (H:1994); without one the tabs take it.
 */
function ToolbarViews({
  tabs,
  period,
  tabsClassName,
  periodClassName,
}: {
  tabs: ReactNode;
  period: ReactNode;
  tabsClassName: string;
  periodClassName: string;
}) {
  return (
    <>
      {tabs ? (
        <div
          data-slot="room-toolbar-tabs"
          className={cn(
            'flex min-w-0',
            period
              ? 'md:max-w-max md:min-w-30 md:flex-[1_1_7.5rem] xl:min-w-0 xl:flex-initial'
              : 'md:min-w-30 md:flex-1 md:basis-0 xl:min-w-0',
            tabsClassName,
          )}
        >
          {tabs}
        </div>
      ) : null}
      {period ? (
        <div
          data-slot="room-toolbar-period"
          className={cn('flex flex-none items-center gap-1.5', periodClassName)}
        >
          {period}
        </div>
      ) : null}
      {!tabs || period ? (
        <span aria-hidden="true" className="flex-1 max-md:hidden" />
      ) : null}
    </>
  );
}

/** The shared Filters popover, when the room has filters and no Filters of its own. */
function ToolbarFilters({
  filters,
  tableId,
  savedViews,
  layout,
  className,
}: {
  filters: RoomToolbarFilters | undefined;
  tableId: string;
  savedViews: boolean;
  layout: RoomToolbarLayout;
  className: string;
}) {
  if (!filters) return null;
  return (
    <RoomFilters
      fields={filters.fields}
      copy={filters.copy}
      savedViewsTableId={savedViews ? tableId : undefined}
      testIdPrefix={tableId}
      phoneRow={layout === 'leads' ? 'tabs' : 'search'}
      className={className}
    />
  );
}

/** The primary where the layout puts it on a phone: floating, or at the end of the tabs' row. */
function ToolbarPrimary({
  primary,
  tableId,
  layout,
}: {
  primary: RoomToolbarProps['primary'];
  tableId: string;
  layout: RoomToolbarLayout;
}) {
  if (!primary) return null;
  const beside = layout === 'primary';
  return (
    <RoomPrimary
      {...primary}
      phone={beside ? 'toolbar' : 'floating'}
      testIdPrefix={tableId}
      className={beside ? 'max-md:order-4 max-md:mt-2.5' : undefined}
    />
  );
}

/** The rows drawn: the `primary` layout has none to share without a primary. */
function drawnLayout(
  asked: RoomToolbarLayout,
  primary: RoomToolbarProps['primary'],
): { layout: RoomToolbarLayout; tabsRowShared: boolean } {
  const layout = asked === 'primary' && !primary ? 'default' : asked;
  return { layout, tabsRowShared: layout === 'actions' || layout === 'primary' };
}

/**
 * A room list's toolbar (KICKOFF §3.5 List toolbar; H:1085–1090,
 * `_patterns.md:92–104`). From `md` one wrapping row, gap 10px 8px: h1 ·
 * tabs · (space) · search · saved views · Filters · Columns · actions ·
 * primary — the tabs take the free space, scrolling or folding into "More"
 * when it runs out (at least 120px on a tablet). On a phone the h1 is for
 * screen readers only (the header chip names the room), the rows follow
 * `layout`, Columns hides and the primary floats. Padding follows the room
 * metrics (`--room-toolbar-pad`: 16px 20px · 12px · 8px 12px).
 */
export function RoomToolbar({
  title,
  tableId,
  tabs,
  period,
  search,
  filters,
  filtersSlot,
  columns,
  actions,
  primary,
  layout: askedLayout = 'default',
  className,
}: RoomToolbarProps) {
  const { layout, tabsRowShared } = drawnLayout(askedLayout, primary);
  const ids = roomToolbarTestIds(tableId);
  const placement = PHONE_PLACEMENT[layout];
  const { applied, apply } = useRoomFilters(filters?.fields ?? NO_FILTERS);
  const savedViews = filters !== undefined && filters.savedViews !== false;

  return (
    <div
      data-slot="room-toolbar"
      data-layout={layout}
      data-testid={ids.toolbar}
      className={cn(
        'flex flex-none flex-wrap items-center gap-x-2 gap-y-2.5 p-(--room-toolbar-pad)',
        tabsRowShared && 'max-md:gap-y-0',
        className,
      )}
    >
      <h1 className={toolbarTitleClassName({ layout, divided: Boolean(tabs ?? period) })}>
        {title}
      </h1>
      <ToolbarViews
        tabs={tabs}
        period={period}
        tabsClassName={placement.tabs}
        periodClassName={placement.period}
      />
      {search ? (
        <RoomSearch {...search} testIdPrefix={tableId} className={placement.search} />
      ) : null}
      {savedViews ? (
        <DataTableSavedViews
          tableId={tableId}
          activeFilters={applied}
          onApply={(view) => apply(view.filters)}
          className={placement.savedViews}
        />
      ) : null}
      {filtersSlot ? (
        <div
          data-slot="room-toolbar-filters"
          className={cn('flex flex-none', placement.filters)}
        >
          {filtersSlot}
        </div>
      ) : (
        <ToolbarFilters
          filters={filters}
          tableId={tableId}
          savedViews={savedViews}
          layout={layout}
          className={placement.filters}
        />
      )}
      {columns}
      {tabsRowShared ? (
        // Ends the phone's search row, so the tabs and their button share the next.
        <span
          aria-hidden="true"
          className="hidden max-md:order-3 max-md:block max-md:basis-full"
        />
      ) : null}
      {actions ? (
        <div
          data-slot="room-toolbar-actions"
          className={cn('flex flex-none items-center gap-2', placement.actions)}
        >
          {actions}
        </div>
      ) : null}
      <ToolbarPrimary primary={primary} tableId={tableId} layout={layout} />
    </div>
  );
}
