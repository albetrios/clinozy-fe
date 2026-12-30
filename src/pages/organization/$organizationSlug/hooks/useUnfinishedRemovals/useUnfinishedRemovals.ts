import { useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';

import { organizationPicker } from '@/lib/routes/index.ts';
import { readRemovalNotes } from '@/shared/hooks/useDeferredRowRemoval/removal-notes.ts';
import { useMeContext } from '@/shared/hooks/useMeContext/index.ts';
import { renewSessionAfterLeaving } from '@/shared/tenancy/switch.ts';

/**
 * On entering a clinic, finish the removals this person confirmed here that never got an answer
 * (`resumeRemovals`). The code for it loads only when the device has one noted.
 */
export function useUnfinishedRemovals(): void {
  const navigate = useNavigate();
  const context = useMeContext().data;
  const organizationId = context?.activeOrganization?.id;
  const userId = context?.user.id;

  useEffect(() => {
    if (!(organizationId && userId)) return;
    if (readRemovalNotes({ organizationId, userId }).length === 0) return;
    void import('@/shared/hooks/useDeferredRowRemoval/resume-removals.ts')
      .then(({ resumeRemovals }) =>
        resumeRemovals({
          organizationId,
          userId,
          onLeft: async () => {
            if (await renewSessionAfterLeaving(organizationId)) {
              await navigate({ ...organizationPicker(), replace: true });
            }
          },
        }),
      )
      // Still noted: the next start asks again.
      .catch(() => undefined);
  }, [navigate, organizationId, userId]);
}
