# `pages/organization/$organizationSlug/patients/$patientId/images` — Photos

Route: `/organization/$organizationSlug/patients/$patientId/images` — a section of the patient
file (KICKOFF §6.6, D26; H:827–832; `iterations/launch-2026-09-30-jxmr/intake-files/patient-file.md`).
It renders in the file layout's content column through the family's section frame
(`../shared/components/PatientSection/`). Search (`images.search.ts`): `album` (`private` ·
`lhr`; General when absent), `appointment` (a visit id, or `none`; every photo when absent —
Photos' own visit filter, so the file never carries the visit flow's `appointment` here, bug 187) and
`compare` (2–8 photo ids, comma-joined — the comparison, read by the page with `compareIdsOf`:
fewer than two open nothing, more than eight keep the first eight).

Gated by the file layout (membership, the `app-patients` module, the org status, the
section's `patient:clinical_record:read`); in-room access is `useAppAccess` through
`shared/hooks/usePhotoAccess/`: the Private album by `patient:private_album:read`
(`passesPatientFileGate(access, 'privateAlbum')`; View-as previews it for Doctor, Admin and
Owner) — a member without it following `?album=private` gets the permission toast and General —
every write (upload, Photo details) by `patient:update` (`canWrite`), and delete and its
restore (the toast's Undo) by `patient:update` and Patients delete, `patient:delete` (`canDelete`),
as the server asks (VC8; bug 95) — without it the grid and the viewer show no
Delete.
Registered in `src/app/routes/routeTree.tsx` through the file's one lazy module
(`../patient-id.sections.ts`).

## Data (clinozy-be, api-integration §5.4)

- **Read:** `GET /app/patients/:patient_id/images?album=&appointment_id=` (or
  `has_appointment=false` for "Not attached to a visit"), cursor pages of 12
  (`@/shared/hooks/usePatientPhotos/`, `shared/photo-view.ts` `photoListParamsOf`). The section
  and the viewer ask for the same params, so they share one cached list. The tabs' counts are the
  server's `meta.album_counts` (Private only for a member with its code); "3 photos" and "Load
  more · 4 left" read `meta.pagination.estimated_total`. One photo: `GET …/images/:id`.
- **Visits** (the filter, Photo details): the person's bookings (`usePersonAppointments`) that
  were checked in or completed — the only ones the API files a photo under.
- **Writes:** `POST …/images` per uploaded JPG / PNG, `PATCH …/images/:id` with
  `expected_updated_at`, `DELETE …?reason=&note=`, `POST …/restore` (the toast's Undo).
- **The photo (clinozy-be D86):** each tile shows the photo from its `file_url`
  (`../shared/components/PhotoThumb/`) under its body part and stage, its name and day fading in on
  hover; a link lives 15 minutes, so the list reads again every 5 and on the tab's return, keeping
  a link while it has life left (`@/shared/api/app/file-links.ts`). A photo whose upload is gone
  shows the image glyph with its name and day always on.

## The section (L-44)

- **Toolbar** (`components/PhotoToolbar/`): the album tabs General · Private · LHR on the shared
  segmented track, each with the server's count, "3 photos", the visit filter "All photos ⌄"
  ("All photos" · "Not attached to a visit" · each visit a photo can be filed under, "#2790 ·
  Completed"), the S / M / L radios — the size is a device pref
  (`useDevicePrefsStore.photoSize`). The design's per-visit photo count goes: the API counts by
  album only (G4).
- **Grid** (`components/PhotoGrid/`): a group per day, named by the rooms' one time rule
  (`useAppClock().day`: "Today", "Yesterday", "Mon", "24 Sep") with its visit's service, square
  tiles at 112 / 160 / 224px with the body-part and stage pills, a check circle at the top end
  and the caption bar (always shown; Edit and Delete at M and L). The groups flow side by side
  and wrap, each only as wide as its photos, so single-photo visits share a row
  (change-patient-overview-photos). The design's "3 photos · …" per day goes (a day can run across
  pages). A tile opens the viewer (`$imageId/`), Edit opens Photo details (`$imageId/edit/`),
  Delete the reason confirm ("Wrong patient" → `mistake` · "Blurry / retake" → `not_needed`, Q24 ·
  "Duplicate" · "Other" with its note; "Photo deleted" with Undo).
- **Paging:** a page of 12, then "Load more · 4 left" reads the next page.
- **Upload** (change-patient-overview-photos): for a member who uploads, the strip above the
  grid (`components/PhotoUploadZone/`) — "Drop photos here", "or paste a copied image · JPG or PNG
  up to 10 MB · Adds to General", "Choose photos" and, below `md` (a phone, a tablet held upright), "Take photo" (the
  camera input, `capture="environment"`). Files dropped on the section (the dashed outline 8px
  inside and the veil "Drop to add to General", `../shared/hooks/usePhotoDrop/`), an image pasted
  on it outside a field and a dialog (`../shared/hooks/usePhotoPaste/`), "Upload images" and the
  Add menu's "Photo" go through the shared upload tray into the album on screen — "2 photos
  uploaded to General" (`../shared/hooks/usePatientPhotoUpload/`). A drop with no JPG or PNG says
  "Drop image files" (the API files no other type).
- **Selection** (`hooks/usePhotoSelection/`, `components/PhotoSelectionBar/`): "Select" in the
  toolbar or a tile's check circle turns it on; a tap then picks (a ring and a filled check) and
  Edit / Delete step aside. At most eight — the ninth says "You can compare up to 8 photos at a
  time". The bar pinned to the bottom (above the phone's tab bar): × , "3 selected", "Pick 2 to 8
  photos to compare", Clear, Compare (from two). Esc or "Done" leaves.
- **Comparison** (`components/PhotoCompare/`, `?compare=`): full screen on the viewer's dark
  chrome — "Compare photos", "4 photos · 23 Jul – Today", Linked ↔ Separate, One row ↔ Grid
  (one row up to four, a grid from five; a phone shows two columns), the zoom group (Linked) or
  "Reset all" (Separate; not on a phone) and Close — the radios in words, no icons (each icon
  the app registers rides the first-paint chunk); the photos oldest first
  (`shared/photo-compare.ts`), each with its place and day, its pills and "Start" / "+21 days"
  from the first. **Linked** (`shared/hooks/usePhotoZoom/`): the wheel, the buttons, a
  double-click, a pinch or a drag on any panel moves every photo by the same step from where it
  stands, so photos aligned one by one stay aligned. **Separate**: a gesture moves the photo under
  it, and each panel has its own zoom group (− · its level, which resets it · +) in its bottom end
  corner. `+ − 0` act on every photo in both. **Remembered on this device**
  (`useDevicePrefsStore`): the mode, the layout once picked, and — per comparison, keyed by its
  photo ids sorted — where each photo stands (the pan a share of the panel, so it holds across
  layouts); 24 comparisons are kept. × takes one out while more than two remain; Esc and Back
  close it. Each photo is read by its id (`usePatientPhotosByIds`, the viewer's query and cache).
- **Empty / failed:** for a member who uploads, the empty album is the drop zone — the Photos art,
  "No photos in General yet", the upload line and "Choose photos"; for a reader, "No photos in
  General yet" · "Drag photos here or upload from your computer."; an album
  that cannot be read says why in its place, with "Try again".

## Files

| File                                    | Responsibility                                                                                                                       |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `images.route.tsx`                      | Route marker — exports `Component` rendering `PatientImagesPage`.                                                                    |
| `images.manifest.ts`                    | Manifest — `kind: 'layout'` over `$imageId`, permission `organization:read`, title "Photos".                                         |
| `images.search.ts`                      | URL schema (`validateSearch`): `album`, `appointment`, `compare` typed only (the router passes it through). Rides the entry chunk.   |
| `PatientImagesPage.tsx`                 | The section: toolbar, upload, grid, paging, drop, paste, selection, the delete confirm, the comparison; hosts the dialogs' `Outlet`. |
| `components/PhotoToolbar/`              | Album tabs, count, visit filter, Select / Done, size radios.                                                                         |
| `components/PhotoGrid/`                 | Day groups (side by side) and tiles, with the check circle and select mode.                                                          |
| `components/PhotoUploadZone/`           | The upload strip and the empty album's drop zone.                                                                                    |
| `components/PhotoSelectionBar/`         | The selection bar: count, hint, Clear, Compare.                                                                                      |
| `components/PhotoCompare/`              | The comparison (`?compare=`): panels, Linked ↔ Separate, One row ↔ Grid, the remembered framings.                                    |
| `hooks/usePhotoSelection/`              | The picks (at most eight), Esc to leave.                                                                                             |
| `shared/photo-looks.ts`                 | Album icons and tones, body-part and stage tones, the S / M / L looks.                                                               |
| `shared/photo-compare.ts`               | The comparison's ids (`compareIdsOf`, 2–8), order, "+N days", layouts, zoom modes, columns and the key it is remembered under.       |
| `shared/components/PhotoUnread/`        | The drawer's shell for a photo whose read failed: why, and "Try again" (the viewer and Photo details).                               |
| `shared/components/PhotoChrome/`        | The dark chrome's round button and zoom group (the bar's, and a comparison panel's glass pill).                                      |
| `shared/hooks/usePhotoZoom/`            | Zoom and pan of many photos — the viewer's one, the comparison's Linked or Separate.                                                 |
| `shared/photo-view.ts`                  | The read's params, the visit filter, day groups, the filter's visits, stepping a list.                                               |
| `shared/components/PhotoDeleteConfirm/` | "Delete this photo?" with its reasons and Undo.                                                                                      |
| `shared/hooks/usePhotoAccess/`          | What the member may do with the photos.                                                                                              |
| `shared/hooks/usePhotoVisits/`          | The visits a photo can be filed under.                                                                                               |
| `shared/hooks/useMissingPhoto/`         | "Photo not found" for a photo that is not there, and back to the section.                                                            |
| `$imageId/`                             | The photo viewer — see its overview.                                                                                                 |
| `__tests__/integration/`                | The tests' router (`__tests__/integration/photos-test-router.tsx`) and in-memory API (`__tests__/integration/photo-api-double.ts`).  |

A tile's photo is the family's `../shared/components/PhotoThumb/` (the viewer's stage and the
Overview's Photos card show it too).

## Test ids

`patient-section-images` — the section's root; `patient-photos` (the drop zone),
`patient-photos-tab-<album>`, `patient-photos-visit-filter`, `patient-photos-size-<size>`,
`patient-photos-day`, `patient-photo-tile`, `patient-photo-edit`, `patient-photo-delete`,
`patient-photos-load-more`, `patient-photos-empty`, `patient-photos-input`, `patient-photos-camera`;
the upload's `patient-photos-upload`, `patient-photos-choose`, `patient-photos-take`,
`patient-photos-drop-veil`; selection's `patient-photos-select`, `patient-photo-check`,
`patient-photos-selection` (`-count`, `-clear`, `-done`), `patient-photos-compare`; the
comparison's `patient-photo-compare` (`-stage`, `-panel`, `-pending`, `-since`, `-remove`,
`-layout`, `-layout-<row|grid>`, `-zoom-out`, `-zoom-reset`, `-zoom-in`, `-close`); the delete's
`confirm-reason-<mistake|not-needed|duplicate|other>` (`docs/reference/e2e-testids-inventory.md` ›
Patient file).
