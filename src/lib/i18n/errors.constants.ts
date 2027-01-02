import { I18N_NAMESPACES } from './namespaces.ts';

/** i18next namespace holding the error-screen copy. */
export const ERRORS_NS = I18N_NAMESPACES.errors;

/** Translation keys for error copy (global, route, status and widget fallbacks, toasts, API and frontend errors) in the errors namespace. */
export const ERRORS_KEYS = {
  global: {
    title: 'global.title',
    message: 'global.message',
    reload: 'global.reload',
  },
  route: {
    notFound: 'route.notFound',
    pageNotFound: 'route.pageNotFound',
    recordNotFound: 'route.recordNotFound',
    generic: 'route.generic',
    pageTitle: 'route.pageTitle',
    pageMessage: 'route.pageMessage',
    tryAgain: 'route.tryAgain',
    goHome: 'route.goHome',
    refresh: 'route.refresh',
    forbidden: 'route.forbidden',
    /** The 403's heading — the sentence above is its line. */
    forbiddenTitle: 'route.forbiddenTitle',
    /** The right to save the open form was taken away; the form stays, view only. */
    rightLost: 'route.rightLost',
    signOut: 'route.signOut',
    signingOut: 'route.signingOut',
  },
  /** The public status pages' own words (404, 403, the full-page failure). */
  public: {
    /** The label above the heading: "Error 404". */
    status: 'public.status',
    missingTitle: 'public.missingTitle',
    goBack: 'public.goBack',
    brokenLabel: 'public.brokenLabel',
  },
  /** Blocked-organization status screen (guard target, not a crash). */
  suspended: {
    title: 'suspended.title',
    message: 'suspended.message',
    switchOrganization: 'suspended.switchOrganization',
  },
  widget: {
    unavailable: 'widget.unavailable',
    message: 'widget.message',
    retry: 'widget.retry',
    unavailableShort: 'widget.unavailableShort',
    controlRetry: 'widget.controlRetry',
    pageContent: 'widget.pageContent',
    navigation: 'widget.navigation',
    emailBanner: 'widget.emailBanner',
    organizationSwitcher: 'widget.organizationSwitcher',
    commandPalette: 'widget.commandPalette',
    settings: 'widget.settings',
    appearance: 'widget.appearance',
    sessionTimeout: 'widget.sessionTimeout',
    securityCheck: 'widget.securityCheck',
    payment: 'widget.payment',
    cancellation: 'widget.cancellation',
  },
  toast: {
    dismiss: 'toast.dismiss',
    undo: 'toast.undo',
    undone: 'toast.undone',
    processing: 'toast.processing',
  },
  api: {
    fallback: 'api.fallback',
    unexpected: 'api.unexpected',
    http400: 'api.http400',
    http401: 'api.http401',
    http403: 'api.http403',
    http404: 'api.http404',
    http409: 'api.http409',
    http422: 'api.http422',
    http429: 'api.http429',
    http500: 'api.http500',
    http502: 'api.http502',
    http503: 'api.http503',
    /** A stale save's toast action: load the record again (`409 record_changed`). */
    reload: 'api.reload',
    /**
     * A stale save in our own words (`409 record_changed`) — never the server's detail, which
     * names a user id and an ISO time.
     */
    recordChanged: 'api.recordChanged',
    /** The same refusal after a save of the person's own that failed: it may be their own change. */
    recordChangedSinceTry: 'api.recordChangedSinceTry',
    /** A write whose answer never came: it may be saved. */
    unanswered: 'api.unanswered',
    /** A write tried offline: it never left. */
    notSent: 'api.notSent',
    /** No answer at all: offline, a refused connection, or none in time. */
    unreachable: 'api.unreachable',
    /** A corrected retry of a save that had got through after all. */
    earlierSaveLanded: 'api.earlierSaveLanded',
    /** clinozy-be's `error.reason` codes said in our own words (D83 #170 and the tenancy guards). */
    reasons: {
      missingPermission: 'api.reasons.missingPermission',
      ownerMembershipFixed: 'api.reasons.ownerMembershipFixed',
      ownerCannotLeave: 'api.reasons.ownerCannotLeave',
      ownerRoleFixed: 'api.reasons.ownerRoleFixed',
      systemRoleFixed: 'api.reasons.systemRoleFixed',
      roleLocked: 'api.reasons.roleLocked',
      transitionNotAllowed: 'api.reasons.transitionNotAllowed',
      seatLimitReached: 'api.reasons.seatLimitReached',
      membershipAlreadyExists: 'api.reasons.membershipAlreadyExists',
      organizationSlugExists: 'api.reasons.organizationSlugExists',
      disposableEmail: 'api.reasons.disposableEmail',
      organizationReadOnly: 'api.reasons.organizationReadOnly',
      subscriptionNotPastDue: 'api.reasons.subscriptionNotPastDue',
      noOpenInvoice: 'api.reasons.noOpenInvoice',
      defaultCardInUse: 'api.reasons.defaultCardInUse',
      subscriptionPaymentReceived: 'api.reasons.subscriptionPaymentReceived',
      billingCycleFixed: 'api.reasons.billingCycleFixed',
      accountNotActive: 'api.reasons.accountNotActive',
      loginMethodTurnedOff: 'api.reasons.loginMethodTurnedOff',
      safetyCheckNotPassed: 'api.reasons.safetyCheckNotPassed',
      /** "Riya Shah holds this lead until 4 Jan, 9:51 pm" — a refused claim (`lead_held`, bug 175). */
      leadHeld: 'api.reasons.leadHeld',
      /** "Riya Shah holds this lead" — `lead_held` where no clock words the end of the hold. */
      leadHeldBy: 'api.reasons.leadHeldBy',
      /** A claim of a closed lead (`lead_closed`, bug 168). */
      leadClosed: 'api.reasons.leadClosed',
      /** "This person already has an open lead, #48" (`lead_open_exists`, bug 175). */
      leadOpenExists: 'api.reasons.leadOpenExists',
      /** An eleventh person on a lead's team (`lead_involved_full`, bug 123). */
      leadTeamFull: 'api.reasons.leadTeamFull',
    },
  },
  frontend: {
    query: {
      loadFailed: 'frontend.query.loadFailed',
      retry: 'frontend.query.retry',
    },
    /** The profile form's own messages. */
    profile: {
      nameRequired: 'frontend.profile.nameRequired',
      nameTooLong: 'frontend.profile.nameTooLong',
      jobTitleTooLong: 'frontend.profile.jobTitleTooLong',
    },
    /** The "are you human" check in front of a sign-in button (`useCaptchaIntent`). */
    safetyCheck: {
      loadFailed: 'frontend.safetyCheck.loadFailed',
      notFinished: 'frontend.safetyCheck.notFinished',
    },
    organization: {
      roleRequired: 'frontend.organization.roleRequired',
      updateFailed: 'frontend.organization.updateFailed',
      updateSuccess: 'frontend.organization.updateSuccess',
      createSuccess: 'frontend.organization.createSuccess',
      createdSwitchFailed: 'frontend.organization.createdSwitchFailed',
      nameRequired: 'frontend.organization.nameRequired',
      nameTooLong: 'frontend.organization.nameTooLong',
      slugTooLong: 'frontend.organization.slugTooLong',
      slugFormat: 'frontend.organization.slugFormat',
      logoInvalidType: 'frontend.organization.logoInvalidType',
      logoTooLarge: 'frontend.organization.logoTooLarge',
      logoReadFailed: 'frontend.organization.logoReadFailed',
      logoUpdated: 'frontend.organization.logoUpdated',
      logoRemoved: 'frontend.organization.logoRemoved',
    },
    account: {
      copyFailed: 'frontend.account.copyFailed',
      copySuccess: 'frontend.account.copySuccess',
      accountDeletionPending: 'frontend.account.accountDeletionPending',
      avatarInvalidType: 'frontend.account.avatarInvalidType',
      avatarTooLarge: 'frontend.account.avatarTooLarge',
      avatarUpdated: 'frontend.account.avatarUpdated',
      avatarRemoved: 'frontend.account.avatarRemoved',
    },
    upload: {
      storageUnreachable: 'frontend.upload.storageUnreachable',
      storageRejected: 'frontend.upload.storageRejected',
      notConfirmed: 'frontend.upload.notConfirmed',
      invalidFileName: 'frontend.upload.invalidFileName',
      contentMismatch: 'frontend.upload.contentMismatch',
      empty: 'frontend.upload.empty',
      nameEnding: 'frontend.upload.nameEnding',
      recordChanged: 'frontend.upload.recordChanged',
      tooLarge: 'frontend.upload.tooLarge',
      tooManyWaiting: 'frontend.upload.tooManyWaiting',
      typeNotAllowed: 'frontend.upload.typeNotAllowed',
    },
    viewAs: {
      readOnly: 'frontend.viewAs.readOnly',
    },
    workspaceSwitched: {
      notSaved: 'frontend.workspaceSwitched.notSaved',
    },
    profileUpdated: 'frontend.profileUpdated',
    hooks: {
      passkeys: {
        addFailed: 'frontend.hooks.passkeys.addFailed',
        removeFailed: 'frontend.hooks.passkeys.removeFailed',
        addSuccess: 'frontend.hooks.passkeys.addSuccess',
        removeSuccess: 'frontend.hooks.passkeys.removeSuccess',
      },
      mfa: {
        disableFailed: 'frontend.hooks.mfa.disableFailed',
        enableSuccess: 'frontend.hooks.mfa.enableSuccess',
        disableSuccess: 'frontend.hooks.mfa.disableSuccess',
        alreadyOff: 'frontend.hooks.mfa.alreadyOff',
      },
      members: {
        updateRoleFailed: 'frontend.hooks.members.updateRoleFailed',
        removeFailed: 'frontend.hooks.members.removeFailed',
        updateFailed: 'frontend.hooks.members.updateFailed',
        updateRoleSuccess: 'frontend.hooks.members.updateRoleSuccess',
        updateSuccess: 'frontend.hooks.members.updateSuccess',
        removeSuccess: 'frontend.hooks.members.removeSuccess',
        suspendSuccess: 'frontend.hooks.members.suspendSuccess',
        reactivateSuccess: 'frontend.hooks.members.reactivateSuccess',
      },
      roles: {
        createFailed: 'frontend.hooks.roles.createFailed',
        updateFailed: 'frontend.hooks.roles.updateFailed',
        deleteFailed: 'frontend.hooks.roles.deleteFailed',
        createSuccess: 'frontend.hooks.roles.createSuccess',
        updateSuccess: 'frontend.hooks.roles.updateSuccess',
        deleteSuccess: 'frontend.hooks.roles.deleteSuccess',
      },
      apiKeys: {
        createFailed: 'frontend.hooks.apiKeys.createFailed',
        renameFailed: 'frontend.hooks.apiKeys.renameFailed',
        revokeFailed: 'frontend.hooks.apiKeys.revokeFailed',
        createSuccess: 'frontend.hooks.apiKeys.createSuccess',
        renameSuccess: 'frontend.hooks.apiKeys.renameSuccess',
        revokeSuccess: 'frontend.hooks.apiKeys.revokeSuccess',
        turnOnSuccess: 'frontend.hooks.apiKeys.turnOnSuccess',
      },
      sessions: {
        signOutFailed: 'frontend.hooks.sessions.signOutFailed',
        signOutSuccess: 'frontend.hooks.sessions.signOutSuccess',
      },
      notifications: {
        updateFailed: 'frontend.hooks.notifications.updateFailed',
        updateManyFailed: 'frontend.hooks.notifications.updateManyFailed',
        savePreferencesFailed: 'frontend.hooks.notifications.savePreferencesFailed',
        savePreferencesSuccess: 'frontend.hooks.notifications.savePreferencesSuccess',
      },
      webhooks: {
        createFailed: 'frontend.hooks.webhooks.createFailed',
        deleteFailed: 'frontend.hooks.webhooks.deleteFailed',
        createSuccess: 'frontend.hooks.webhooks.createSuccess',
        deleteSuccess: 'frontend.hooks.webhooks.deleteSuccess',
        updateSuccess: 'frontend.hooks.webhooks.updateSuccess',
      },
      subscription: {
        changePlanFailed: 'frontend.hooks.subscription.changePlanFailed',
        changePlanSuccess: 'frontend.hooks.subscription.changePlanSuccess',
        cancelSuccess: 'frontend.hooks.subscription.cancelSuccess',
        resumeSuccess: 'frontend.hooks.subscription.resumeSuccess',
      },
      invitations: {
        sendFailed: 'frontend.hooks.invitations.sendFailed',
        sendSuccess: 'frontend.hooks.invitations.sendSuccess',
        resendSuccess: 'frontend.hooks.invitations.resendSuccess',
        cancelSuccess: 'frontend.hooks.invitations.cancelSuccess',
      },
    },
  },
} as const;
