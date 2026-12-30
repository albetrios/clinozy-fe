import { useEffect, useEffectEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { notify } from '@/shared/notify/index.ts';

import { RX_KEYS, RX_NS } from '../../prescriptions.constants.ts';
import type { PrescriptionDrawerProps } from './PrescriptionDrawer.tsx';
import { rxLeftOutOf } from './rx-form.ts';
import { useRxLimitNotice } from './use-rx-add-lines.ts';

/**
 * What a new prescription says once as it opens: a kit handed over that could not be opened, and
 * medicines past the 30 it holds.
 */
export function useRxStartNotices({
  prescription,
  medicines,
  kitItems,
  isKitMissing,
}: Pick<
  PrescriptionDrawerProps,
  'prescription' | 'medicines' | 'kitItems' | 'isKitMissing'
>) {
  const { t } = useTranslation(RX_NS);
  const sayLeftOut = useRxLimitNotice();
  const say = useEffectEvent(() => {
    if (prescription) return;
    if (isKitMissing) {
      notify.warning(t(RX_KEYS.quickFill.kitMissing), { id: 'rx-start-kit' });
    }
    const leftOut = rxLeftOutOf({ medicines, kitItems });
    if (leftOut > 0) sayLeftOut(leftOut);
  });
  useEffect(() => say(), []);
}
