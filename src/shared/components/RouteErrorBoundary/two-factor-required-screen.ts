import { ensureNamespace } from '@/lib/i18n/load-namespace.ts';
import { I18N_NAMESPACES } from '@/lib/i18n/namespaces.ts';
import { useLocaleStore } from '@/shared/store/useLocaleStore/index.ts';

import { TwoFactorRequired } from './TwoFactorRequired.tsx';

/**
 * The 2FA screen with its copy in: its words live in `settings`, which the root's Settings warm-up
 * has usually loaded already — when the route met the refusal first, they are fetched here, after
 * this chunk, so the first paint carries neither.
 */
export async function loadTwoFactorRequiredScreen() {
  await ensureNamespace(useLocaleStore.getState().locale, I18N_NAMESPACES.settings);
  return { default: TwoFactorRequired };
}
