import { useTranslation } from 'react-i18next';

import { Button } from '@/shared/components/ui/button.tsx';

import { useStockWords } from '../../hooks/useStockWords/index.ts';
import type { StockItemRow } from '../../stock-contracts.ts';
import { STOCK_DRAWER_KEYS, STOCK_DRAWERS_NS } from '../../stock-drawers.constants.ts';

const K = STOCK_DRAWER_KEYS.check;

/**
 * Under a count whose stock moved since it was typed (bug 51): what the stock was then, and "Still
 * 9 piece" — the same count against the stock now. Until that is pressed, or the count is typed
 * again, no save goes through, however often Save is pressed: nobody can tell whether what moved
 * came before or after the counting.
 */
export function StockStillCounted({
  item,
  seenMilli,
  counted,
  onConfirm,
  testId,
}: {
  item: Pick<StockItemRow, 'name' | 'unit'>;
  /** The stock on the screen when the count was typed, units ×1000. */
  seenMilli: number;
  /** The count as the button says it: "9 piece", "45 g". */
  counted: string;
  /** Count against the stock now; the button goes, so this puts the focus back on the count. */
  onConfirm: () => void;
  testId: string;
}) {
  const { t } = useTranslation(STOCK_DRAWERS_NS);
  const words = useStockWords();
  const still = t(K.still, { quantity: counted });
  return (
    <span className="text-micro text-muted-foreground-strong flex flex-wrap items-center gap-x-2 tabular-nums">
      {t(K.wasSeen, { quantity: words.units(item, seenMilli) })}
      <Button
        type="button"
        variant="link"
        aria-label={`${still} · ${item.name}`}
        onClick={onConfirm}
        className="text-micro h-6 p-0 underline"
        data-testid={testId}
      >
        {still}
      </Button>
    </span>
  );
}
