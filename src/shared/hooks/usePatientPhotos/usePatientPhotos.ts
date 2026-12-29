import {
  type InfiniteData,
  type QueryClient,
  useQueries,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';

import { PUBLIC_ID } from '@/lib/routes/search-params.ts';
import type { DeleteReason } from '@/shared/api/app/app-schema.ts';
import { FILE_LINK_QUERY_OPTIONS, forgetFileLink } from '@/shared/api/app/file-links.ts';
import {
  deletePatientPhoto,
  fetchPatientPhoto,
  listPatientPhotos,
  patientImageQueryKeys,
  restorePatientPhoto,
  updatePatientPhoto,
} from '@/shared/api/app/patient-images-api.ts';
import type {
  PatientPhoto,
  PatientPhotoAlbumCounts,
  PatientPhotoChange,
  PatientPhotoListParams,
  PatientPhotoPage,
} from '@/shared/api/app/patient-images-contracts.ts';
import { isNotFound } from '@/shared/errors/HttpError.ts';
import { type LoadFailure, queryFailure } from '@/shared/errors/load-failure.ts';
import { useAppMutation } from '@/shared/hooks/useAppMutation/index.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import type { CrudMutationOptions } from '@/shared/hooks/useCreate/index.ts';
import { useCursorList } from '@/shared/hooks/useCursorList/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

/**
 * What a photo write refreshes: every photo read (the section, the viewer, the Overview's card)
 * and the person's activity (the server's `system` entry; `messageQueryKeys`, named here so the
 * hook does not load the messages module).
 */
const PHOTO_WRITE_KEYS = [patientImageQueryKeys.all, ['app', 'messages']];

/** {@link usePatientPhotos}: the pages read so far, the server's counts, and the paging. */
export interface PatientPhotoList {
  /** Every photo of the pages read so far, in the read's order (newest first by default). */
  photos: PatientPhoto[];
  /** The photos the params match, as the server counts them; null until it answers. */
  total: number | null;
  /** The live photos in each album (`meta.album_counts`, whatever the other params); null until read. */
  albumCounts: PatientPhotoAlbumCounts | null;
  /** The first page is out. */
  isPending: boolean;
  isSuccess: boolean;
  isError: boolean;
  error: Error | null;
  errorUpdateCount: number;
  isFetching: boolean;
  /** The photos on screen are the previous params' while the new ones load. */
  isRefreshing: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  /** Read the next page — once at a time, however often it is pressed. */
  fetchNextPage: () => void;
  refetch: () => void;
}

/**
 * A patient's photos for the params (`GET /app/patients/:patient_id/images`), a cursor page at
 * a time — `limit` sets the page; "Load more" reads the next. Idle without a patient or an
 * organization, or with `enabled` false (the member's `patient:clinical_record:read` decides
 * whether the file shows photos at all). The server leaves the Private album out for a member
 * without `patient:private_album:read`. A failed read raises no toast: the screen says so in
 * place and offers Retry.
 */
export function usePatientPhotos(
  patientId: string,
  params: PatientPhotoListParams = {},
  { enabled = true }: { enabled?: boolean } = {},
): PatientPhotoList {
  const organizationId = useOrganizationId();
  const { rows, firstPage, ...list } = useCursorList({
    queryKey: patientImageQueryKeys.list(organizationId, patientId, params),
    queryFn: (after) => listPatientPhotos(patientId, params, after),
    // Each photo's `file_url` lapses 15 minutes after the read (D86): read again before then
    ...FILE_LINK_QUERY_OPTIONS,
    // The screen renders this failure itself (see above).
    notifyOnError: false,
    enabled: enabled && organizationId !== null && patientId !== '',
  });
  return {
    ...list,
    photos: rows,
    total: firstPage?.total ?? null,
    albumCounts: firstPage?.albumCounts ?? null,
  };
}

/**
 * The waits before the photos are read again for one that would not load: a dropped connection
 * gets three tries, a file that is truly gone no endless ones.
 */
const FRESH_LINK_WAITS_MS = [1_000, 10_000, 60_000] as const;

/** With no failure for this long the tries start over: links signed since may have lapsed. */
const FRESH_LINK_TRIES_RESET_MS = 5 * 60_000;

/**
 * What a screen's photos call when one would not load — its signed link lapsed before the photo
 * was scrolled to, or the connection dropped: the patient's photos are read again for fresh
 * links. One per screen, shared by its photos, so a grid of failures is one read.
 */
export function useFreshPhotoLinks(patientId: string): (failedLink: string) => void {
  const organizationId = useOrganizationId();
  const queryClient = useQueryClient();
  const tries = useRef({ patientId, count: 0, lastFailureAt: 0 });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    },
    [],
  );
  return useCallback(
    (failedLink) => {
      forgetFileLink(failedLink);
      const now = Date.now();
      const last = tries.current;
      const startsOver =
        last.patientId !== patientId ||
        now - last.lastFailureAt > FRESH_LINK_TRIES_RESET_MS;
      const count = startsOver ? 0 : last.count;
      tries.current = { patientId, count, lastFailureAt: now };
      const wait = FRESH_LINK_WAITS_MS[count];
      if (timer.current !== null || wait === undefined) return;
      tries.current.count = count + 1;
      timer.current = setTimeout(() => {
        timer.current = null;
        void queryClient.invalidateQueries(
          { queryKey: patientImageQueryKeys.patient(organizationId, patientId) },
          { cancelRefetch: false },
        );
      }, wait);
    },
    [organizationId, patientId, queryClient],
  );
}

/** The photo as a page already read holds it — what the viewer shows while its own read runs. */
function cachedPhoto(
  queryClient: QueryClient,
  organizationId: string | null,
  patientId: string,
  imageId: string,
): PatientPhoto | undefined {
  const lists = queryClient.getQueriesData<InfiniteData<PatientPhotoPage>>({
    queryKey: [...patientImageQueryKeys.patient(organizationId, patientId), 'list'],
  });
  for (const [, data] of lists) {
    for (const page of data?.pages ?? []) {
      const photo = page.rows.find((row) => row.id === imageId);
      if (photo) return photo;
    }
  }
  return undefined;
}

/**
 * One photo (`GET …/images/:patient_image_id`) — the viewer's and Photo details' read; idle
 * without an id a photo can have. While it runs, the photo a list page already holds stands in, so the viewer
 * opens and steps at once. No toast when it fails: the screen turns a missing photo into
 * "Photo not found".
 */
export function usePatientPhoto(patientId: string, imageId: string) {
  const organizationId = useOrganizationId();
  const queryClient = useQueryClient();
  return useAppQuery({
    queryKey: patientImageQueryKeys.detail(organizationId, patientId, imageId),
    queryFn: () => fetchPatientPhoto({ patientId, imageId }),
    placeholderData: () => cachedPhoto(queryClient, organizationId, patientId, imageId),
    ...FILE_LINK_QUERY_OPTIONS,
    enabled: organizationId !== null && patientId !== '' && PUBLIC_ID.test(imageId),
    // The screen renders this failure itself (see above).
    notifyOnError: false,
  });
}

/** {@link usePatientPhotosByIds}: each photo by its id, in the ids' order. */
export interface PatientPhotosById {
  /** The photos read so far (a list page's copy while its own read runs); a deleted one is left out. */
  photos: PatientPhoto[];
  /** Ids still being read with nothing to stand in. */
  pending: string[];
  /** The photos that could not be read, each with why and how to read it again. */
  failed: { id: string; failure: LoadFailure }[];
}

/**
 * Several photos by id — the comparison's read (change-patient-overview-photos
 * D11): each the viewer's own query (`GET …/images/:patient_image_id`, the same
 * key, so the viewer and the comparison share one cache), a list page's copy
 * standing in while it runs, a deleted photo left out, one that could not be read in `failed`,
 * and no toast — the comparison says it in the photo's place.
 */
export function usePatientPhotosByIds(
  patientId: string,
  ids: readonly string[],
): PatientPhotosById {
  const organizationId = useOrganizationId();
  const queryClient = useQueryClient();
  const results = useQueries({
    queries: ids.map((imageId) => ({
      queryKey: patientImageQueryKeys.detail(organizationId, patientId, imageId),
      queryFn: () => fetchPatientPhoto({ patientId, imageId }),
      placeholderData: () => cachedPhoto(queryClient, organizationId, patientId, imageId),
      ...FILE_LINK_QUERY_OPTIONS,
      enabled: organizationId !== null && patientId !== '',
      meta: { notifyOnError: false },
    })),
  });
  const photos: PatientPhoto[] = [];
  const pending: string[] = [];
  const failed: PatientPhotosById['failed'] = [];
  results.forEach((result, index) => {
    const id = ids[index] ?? '';
    const failure = isNotFound(result.error) ? null : queryFailure(result);
    if (result.data) photos.push(result.data);
    else if (failure) failed.push({ id, failure });
    else if (result.isPending) pending.push(id);
  });
  return { photos, pending, failed };
}

/** A Photo details save: the photo as read and what changed. */
export interface PatientPhotoUpdateVars {
  photo: PatientPhoto;
  change: PatientPhotoChange;
}

/**
 * Save Photo details — not optimistic (the drawer shows "Saving…"), refused when someone saved
 * the photo meanwhile (`409 record_changed`); the screen raises "Photo details saved".
 */
export function useUpdatePatientPhoto(
  options: CrudMutationOptions<PatientPhoto, PatientPhotoUpdateVars> = {},
) {
  return useAppMutation<PatientPhoto, PatientPhotoUpdateVars>({
    mutationFn: (vars, action) => updatePatientPhoto({ ...vars, ...action }),
    invalidateKeys: PHOTO_WRITE_KEYS,
    ...options,
  });
}

/** A photo delete: the photo and the confirm's reason and note. */
export interface PatientPhotoDeleteVars {
  photo: PatientPhoto;
  reason: DeleteReason;
  note: string | null;
}

/**
 * Delete a photo — optimistic: it leaves every cached page at once and comes back if the write
 * fails; the counts follow from the refetch. No toast of its own: the reason confirm's `undo`
 * shows "Photo deleted" with Undo, which runs {@link useRestorePatientPhoto}.
 */
export function useDeletePatientPhoto(
  options: CrudMutationOptions<void, PatientPhotoDeleteVars> = {},
) {
  return useAppMutation<void, PatientPhotoDeleteVars, unknown, PatientPhoto>({
    mutationFn: ({ photo, reason, note }) =>
      deletePatientPhoto({ patientId: photo.patientId, imageId: photo.id, reason, note }),
    invalidateKeys: PHOTO_WRITE_KEYS,
    optimisticInfinite: {
      queryKey: patientImageQueryKeys.all,
      update: (rows, { photo }) => rows.filter((row) => row.id !== photo.id),
    },
    ...options,
  });
}

/** Put a deleted photo back (`POST …/restore`) — the Undo of "Photo deleted"; silent on success. */
export function useRestorePatientPhoto(
  options: CrudMutationOptions<PatientPhoto, PatientPhoto> = {},
) {
  return useAppMutation<PatientPhoto, PatientPhoto>({
    mutationFn: (photo, action) =>
      restorePatientPhoto({ patientId: photo.patientId, imageId: photo.id, ...action }),
    invalidateKeys: PHOTO_WRITE_KEYS,
    ...options,
  });
}
