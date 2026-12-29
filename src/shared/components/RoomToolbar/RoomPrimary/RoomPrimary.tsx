import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils.ts';
import type { Tone } from '@/shared/api/app/app-schema.ts';
import { Picker, type PickerMinWidthValue } from '@/shared/components/Picker/index.ts';
import {
  ROOM_TOOLBAR_KEYS,
  ROOM_TOOLBAR_NS,
  roomToolbarTestIds,
} from '@/shared/components/RoomToolbar/room-toolbar.constants.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { useViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { type AppIcon, ChevronDown, Plus } from '@/shared/icons/index.ts';

/** One create action of a room ("New patient", "Pay", "Receive"). */
export interface RoomAction {
  /** Stable id — the test id (`<prefix>-<id>`), e.g. `new-patient`. */
  id: string;
  label: string;
  /**
   * One word out of the label ("New" of "New appointment"), shown instead of it
   * on a phone narrower than 30rem when the primary sits in the toolbar there;
   * the label stays the accessible name.
   */
  shortLabel?: string;
  /** Its 16px icon (default `Plus`). */
  icon?: AppIcon;
  /** The icon's own ink — Payments' "Pay" arrow in `destructive` (`payments.md:17`). */
  iconClassName?: string;
  /** What the action does, on hover ("Pay · money out (rent, supplies, vendors, refunds)"). */
  title?: string;
  /** A create menu row's sub line ("We pay a patient or party back"). */
  sub?: string;
  /** A create menu row's icon tile tone (Give blush, Take sky). */
  tone?: Tone;
  /** Its group heading in the "⌄" menu ("Selling", "Buying"; Medical's Create menu, H:5432). */
  group?: string;
  onSelect: () => void;
}

/** Props for {@link RoomPrimary}. */
export interface RoomPrimaryProps {
  /** The primary create action. */
  action: RoomAction;
  /**
   * Other create actions behind a "⌄" segment joined to the primary (the
   * split button); `label` names it (default "More create actions") and
   * `minWidth` widens its list (default 200px).
   */
  menu?: {
    label?: string;
    actions: readonly RoomAction[];
    minWidth?: PickerMinWidthValue;
  };
  /** An outline action paired before the primary (Payments "Pay" + "Receive"). */
  secondary?: RoomAction;
  /**
   * Where a phone draws it: the `floating` "New" (default), or in the `toolbar`
   * — a board that fills the screen has no row to spare under a floating pill.
   */
  phone?: 'floating' | 'toolbar';
  /** Test-id prefix — the room's table id. */
  testIdPrefix: string;
  /** Its place in the toolbar's rows. */
  className?: string;
}

/** The primary's words: on a phone's toolbar the short one, the whole label from 30rem. */
function PrimaryLabel({ label, short }: { label: string; short: string | undefined }) {
  if (!short) return label;
  return (
    <>
      <span className="min-[30rem]:hidden">{short}</span>
      <span className="max-[30rem]:hidden">{label}</span>
    </>
  );
}

/**
 * A button's 16px icon, wrapped: the shadcn `Button` re-pads a button whose
 * direct child is an `svg`, and these keep the design's own padding. A
 * `turned` chevron points up while its list is open.
 */
function ActionIcon({
  icon: Icon,
  turned = false,
  className,
}: {
  icon: AppIcon;
  turned?: boolean;
  className?: string;
}) {
  return (
    <span aria-hidden="true" className="flex">
      <Icon
        className={cn(
          'size-4 transition-transform duration-150',
          turned && 'rotate-180',
          className,
        )}
      />
    </span>
  );
}

/**
 * The "⌄" segment's list: the Picker as an action menu (popover; a sheet on a
 * phone), opened by the chevron segment — a 32px segment joined to the primary
 * in the toolbar, a floating pill at least 44px wide on a phone.
 */
function CreateMenu({
  menu,
  testId,
  side,
}: {
  menu: NonNullable<RoomPrimaryProps['menu']>;
  testId: string;
  side: 'toolbar' | 'fab';
}) {
  const { t } = useTranslation(ROOM_TOOLBAR_NS);
  const label = menu.label ?? t(ROOM_TOOLBAR_KEYS.moreCreate);
  return (
    <Picker
      menu
      label={label}
      value={null}
      options={menu.actions.map((action) => ({
        key: action.id,
        label: action.label,
        sub: action.sub,
        tone: action.tone,
        group: action.group,
        leading: { kind: 'icon', icon: action.icon ?? Plus },
      }))}
      onChange={(id) => menu.actions.find((action) => action.id === id)?.onSelect()}
      align="end"
      minWidth={menu.minWidth ?? 200}
      testId={testId}
      className={cn('flex', side === 'fab' ? 'flex-none' : 'items-stretch')}
      renderTrigger={({ open }) => (
        <Button
          type="button"
          size={side === 'fab' ? 'pill' : 'default'}
          aria-label={label}
          title={label}
          data-testid={testId}
          className={
            side === 'fab'
              ? 'min-w-11 px-3.5'
              : 'border-foreground-soft w-8 rounded-s-none rounded-e-lg border-s px-0'
          }
        >
          <ActionIcon icon={ChevronDown} turned={open} />
        </Button>
      )}
    />
  );
}

/**
 * A room's primary create action (KICKOFF §3.5 Primary, Floating "New";
 * H:1090, H:55–61, H:83). From `md`: a 36px `bg-primary` button with `Plus`
 * 16 and "New <thing>" — split by a 32px "⌄" segment when the room has other
 * create actions, or after an outline partner (Payments' "Pay" + "Receive").
 * On a phone it leaves the toolbar as the floating "New": 52px pills side by
 * side at the inline end, above the tab bar, a showing notice pill and the
 * safe area — its `data-slot="fab"` publishes `--floating-fab-height`
 * (`index.css`) so toasts and the upload tray ride above it. With
 * `phone="toolbar"` it keeps the 36px toolbar button there too, in its short
 * word where the row is narrow.
 */
export function RoomPrimary({
  action,
  menu,
  secondary,
  phone = 'floating',
  testIdPrefix,
  className,
}: RoomPrimaryProps) {
  const ids = roomToolbarTestIds(testIdPrefix);
  const tier = useViewportTier();
  const PrimaryIcon = action.icon ?? Plus;
  const SecondaryIcon = secondary?.icon ?? Plus;

  if (tier === 'phone' && phone === 'floating') {
    // The button's floating pill (52px, 14px, gap 8, the FAB shadow; H:55):
    // a labelled pill is padded 16 / 20, the chevron segment at least 44px wide.
    return createPortal(
      <div
        data-slot="fab"
        data-testid={ids.fab}
        className="z-bar fixed end-4 bottom-[calc(var(--floating-bottom-offset,0rem)+1rem+env(safe-area-inset-bottom,0rem)+var(--floating-notice-height,0rem))] flex items-center gap-2"
      >
        {secondary ? (
          <Button
            type="button"
            variant="outline"
            size="pill"
            data-testid={ids.primary(secondary.id)}
            onClick={secondary.onSelect}
          >
            <ActionIcon icon={SecondaryIcon} className={secondary.iconClassName} />
            {secondary.label}
          </Button>
        ) : null}
        <Button
          type="button"
          size="pill"
          data-testid={ids.primary(action.id)}
          onClick={action.onSelect}
        >
          <ActionIcon icon={PrimaryIcon} className={action.iconClassName} />
          {action.label}
        </Button>
        {menu ? <CreateMenu menu={menu} testId={ids.primaryMenu} side="fab" /> : null}
      </div>,
      document.body,
    );
  }

  const short = tier === 'phone' ? action.shortLabel : undefined;
  return (
    <div
      data-slot="room-primary"
      className={cn('flex flex-none items-center gap-2', className)}
    >
      {secondary ? (
        <Button
          type="button"
          variant="outline"
          title={secondary.title}
          data-testid={ids.primary(secondary.id)}
          onClick={secondary.onSelect}
          // The pair is padded 10 / 14 (H:969); a lone primary 12 / 14.
          className="gap-1.5 ps-2.5 pe-3.5 shadow-none"
        >
          <ActionIcon icon={SecondaryIcon} className={secondary.iconClassName} />
          {secondary.label}
        </Button>
      ) : null}
      <div className="flex h-9 flex-none items-stretch rounded-lg shadow-(--elevation-control)">
        <Button
          type="button"
          title={action.title}
          aria-label={short ? action.label : undefined}
          data-testid={ids.primary(action.id)}
          onClick={action.onSelect}
          className={cn(
            'gap-1.5 ps-3 pe-3.5',
            secondary && 'ps-2.5',
            menu && 'rounded-e-none pe-3',
          )}
        >
          <ActionIcon icon={PrimaryIcon} className={action.iconClassName} />
          <PrimaryLabel label={action.label} short={short} />
        </Button>
        {menu ? <CreateMenu menu={menu} testId={ids.primaryMenu} side="toolbar" /> : null}
      </div>
    </div>
  );
}
