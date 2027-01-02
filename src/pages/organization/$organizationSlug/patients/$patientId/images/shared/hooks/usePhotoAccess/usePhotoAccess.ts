import { passesPatientFileGate } from '@/shared/app/patient-file-sections.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';

import { PHOTO_ALBUMS, type PhotoAlbum } from '../../../images.search.ts';

/** What the member may do with the patient's photos. */
export interface PhotoAccess {
  /** False until access has answered — a `false` below is "not known yet". */
  resolved: boolean;
  /** The Private album — `patient:private_album:read` (a View-as preview: Doctor, Admin, Owner). */
  privateAlbum: boolean;
  /** The albums the member sees, in tab order. */
  albums: readonly PhotoAlbum[];
  /**
   * Upload and Photo details — `patient:update`, the code every photo write needs
   * (`POST` / `PATCH …/images`). Without it the section only shows.
   */
  canWrite: boolean;
  /**
   * Delete and its Undo — `patient:update` and Patients delete (`patient:delete`), as the server
   * asks on `DELETE …/images/:id` and its restore (VC8: the server stays strict, so only Owner,
   * Admin and a role given "Patients · Delete" see it).
   */
  canDelete: boolean;
}

/**
 * The photos' access (api-integration §5.4 Gate): the Private album by its code
 * (`passesPatientFileGate(access, 'privateAlbum')`), every write by Patients edit
 * (`patient:update`), and delete by Patients delete (`patient:delete`) on top. Reading the photos at all is `patient:clinical_record:read`, which
 * decides whether the file offers the section (`viewablePatientFileSections`).
 */
export function usePhotoAccess(): PhotoAccess {
  const access = useAppAccess();
  const resolved = access.isResolved;
  const privateAlbum = resolved && passesPatientFileGate(access, 'privateAlbum');
  const canWrite = resolved && access.can('patients', 'edit');
  return {
    resolved,
    privateAlbum,
    albums: PHOTO_ALBUMS.filter((album) => album !== 'private' || privateAlbum),
    canWrite,
    canDelete: canWrite && access.can('patients', 'delete'),
  };
}
