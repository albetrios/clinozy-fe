import { I18N_NAMESPACES } from '@/lib/i18n/namespaces.ts';

/** Leaving a clinic is an account action, so its copy lives with Settings'. */
export const LEAVE_CLINIC_NS = I18N_NAMESPACES.settings;

/** Leave clinic — `{{clinic}}` is the organisation's name, else `clinicFallback`. */
export const LEAVE_CLINIC_KEYS = {
  title: 'leaveClinic.title',
  description: 'leaveClinic.description',
  /** The confirm's button, and the Account row's heading and button: "Leave clinic". */
  confirm: 'leaveClinic.confirm',
  /** The confirm's cancel: "Stay". */
  stay: 'leaveClinic.stay',
  /** "Leaving <clinic>…", with Undo. */
  pending: 'leaveClinic.pending',
  /** "You left <clinic>". */
  done: 'leaveClinic.done',
  clinicFallback: 'leaveClinic.clinicFallback',
  /** The Account row's line under its heading. */
  body: 'leaveClinic.body',
} as const;
