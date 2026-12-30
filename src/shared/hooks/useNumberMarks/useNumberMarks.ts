import { type NumberMarks, numberMarksOf } from '@/lib/number-marks.ts';
import { useLocaleStore } from '@/shared/store/useLocaleStore/index.ts';

/**
 * The decimal and grouping marks of the person's format locale — what a typed "1.250" means and how
 * a box writes 1250.5. The same object while the locale stays: a control keeps its half-typed text
 * only as long as the marks it was typed in stand.
 */
export function useNumberMarks(): NumberMarks {
  return numberMarksOf(useLocaleStore((state) => state.formatLocale));
}
