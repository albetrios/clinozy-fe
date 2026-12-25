/** Registered i18next namespaces — one per route island or shared domain. */
export const I18N_NAMESPACES = {
  common: 'common',
  layout: 'layout',
  settings: 'settings',
  errors: 'errors',
  consent: 'consent',
  onboarding: 'onboarding',
  auth: 'auth',
  today: 'today',
  leads: 'leads',
  appointments: 'appointments',
  patients: 'patients',
  patientFile: 'patient-file',
  medical: 'medical',
  appStock: 'app-stock',
  payments: 'payments',
  tasks: 'tasks',
  offerings: 'offerings',
  users: 'users',
  branches: 'branches',
  app: 'app',
  print: 'print',
  setup: 'setup',
} as const;

/** Name of one i18next translation namespace registered in `I18N_NAMESPACES`. */
export type I18nNamespace = (typeof I18N_NAMESPACES)[keyof typeof I18N_NAMESPACES];
