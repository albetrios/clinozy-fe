import { useLocation, useParams, useSearch } from '@tanstack/react-router';
import { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import {
  organizationInvoice,
  organizationInvoiceEdit,
} from '@/lib/routes/invoice-builders.ts';
import { organizationPayments } from '@/lib/routes/payments-builders.ts';
import { fetchInvoice, invoiceQueryKeys } from '@/shared/api/app/invoices-api.ts';
import type { InvoiceDetail } from '@/shared/api/app/invoices-contracts.ts';
import { referrerHref, safeReferrer } from '@/shared/app/app-referrer.ts';
import {
  canPayment,
  INVOICE_DRAWER_KEYS,
  INVOICE_DRAWER_NS,
} from '@/shared/components/InvoiceDrawer/index.ts';
import type { LoadFailure } from '@/shared/errors/load-failure.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useAppNavigate } from '@/shared/hooks/useAppNavigate/index.ts';
import { useDialogRouteLocation } from '@/shared/hooks/useCrossRoomDialog/index.ts';
import {
  type DialogRouteRecord,
  useDialogRouteRecord,
} from '@/shared/hooks/useDialogRouteRecord/index.ts';
import { useIsStillAt } from '@/shared/hooks/useIsStillAt/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import {
  type InvoiceCreateSearch,
  validateInvoiceCreateSearch,
} from '../../invoices.dialog-search.ts';
import { validateInvoiceSearch } from '../../invoices.search.ts';

/** The dialog the invoices URL opens (KICKOFF §4, D24; `S:92–94`). */
export type InvoicesDialogRoute =
  | { kind: 'none' }
  /**
   * `/invoices/create` — New invoice, on `?type=&patient=`; on `?copyOf=` the
   * saved invoice it copies (`source`).
   */
  | { kind: 'create'; prefill: InvoiceCreateSearch; source?: InvoiceDetail }
  /** `/invoices/create?copyOf=` until the invoice it copies is read. */
  | ({ kind: 'copy' } & InvoiceRead)
  /** `/invoices/$invoiceId` — the preview with Print; `detail` arrives once loaded. */
  | ({ kind: 'preview' } & InvoiceRead)
  /** `/invoices/$invoiceId/edit` — Edit invoice. */
  | ({ kind: 'edit' } & InvoiceRead);

/** A routed invoice's read: the invoice once loaded, or why it could not be. */
export interface InvoiceRead {
  invoiceId: string;
  detail: InvoiceDetail | undefined;
  /** It could not be read: the drawer's shell shows it in place, with "Try again". */
  failure: LoadFailure | null;
}

/** The dialog, how it closes, and the moves between the preview and the edit. */
export interface InvoicesDialogRouteState {
  dialog: InvoicesDialogRoute;
  /** Back to the room that opened it (`from`, allow-listed), else the Payments ledger. */
  close: () => void;
  /** From the preview to Edit invoice, keeping `from`. */
  openEdit: (invoiceId: string) => void;
  /** From a save to the preview — the invoice's own page. */
  openPreview: (invoiceId: string) => void;
}

const CREATE_PATH = /\/invoices\/create\/?$/;
const EDIT_PATH = /\/invoices\/[^/]+\/edit\/?$/;

/**
 * Which dialog the invoices URL opens over its referrer (KICKOFF §4) — the
 * dialog routes render nothing, so the island reads them here. An invoice id
 * that names no invoice opens nothing: back to the referrer with "Invoice not
 * found · it may have been deleted" (`S:115`) — and so does a copy
 * (`?copyOf=`, the patient file's "Copy invoice") of an invoice that is gone,
 * and an id that is no public id (`invc_…`), never sent. A member without
 * `payment:create` who follows a create link goes back with the permission
 * toast, the invoice it would copy never read. `from`
 * (the room that opened it, allow-listed — `safeReferrer`) is where `close`
 * goes; without one, the Payments ledger, the island's default referrer. Over
 * that room's page (A-P1, `useCrossRoomDialog`) it reads the drawer's own
 * route, every way out goes back to the page as it was, and the move between
 * the preview and the edit stays over it.
 */
export function useInvoicesDialogRoute(): InvoicesDialogRouteState {
  const routeParams = useParams({ strict: false });
  const routePathname = useLocation({ select: (location) => location.pathname });
  const routeSearch: Record<string, unknown> = useSearch({ strict: false });
  const { params, pathname, search, crossRoom } = useDialogRouteLocation({
    params: routeParams,
    pathname: routePathname,
    search: routeSearch,
  });
  const { organizationSlug = '', invoiceId } = params;
  const navigate = useAppNavigate();
  const isStillAt = useIsStillAt();
  const { t } = useTranslation([INVOICE_DRAWER_NS, ERRORS_NS]);
  const access = useAppAccess();
  const organizationId = useOrganizationStore((state) => state.organizationId);
  const detailKey = useCallback(
    (id: string) => invoiceQueryKeys.detail(organizationId, id),
    [organizationId],
  );

  const from = safeReferrer(validateInvoiceSearch(search).from, '');
  const close = useCallback(() => {
    if (crossRoom) {
      crossRoom.close();
      return;
    }
    if (!isStillAt()) return;
    if (from) {
      void navigate({ href: referrerHref(organizationSlug, from), replace: true });
      return;
    }
    void navigate({
      ...organizationPayments(organizationSlug),
      hash: true,
      replace: true,
    });
  }, [crossRoom, from, isStillAt, navigate, organizationSlug]);

  // Moving between the preview and the edit keeps the room to go back to —
  // and, over that room's page, the page (`useAppNavigate`).
  const openEdit = useCallback(
    (id: string) => {
      void navigate({
        ...organizationInvoiceEdit(organizationSlug, id),
        search: from ? { from } : {},
        replace: true,
      });
    },
    [from, navigate, organizationSlug],
  );
  const openPreview = useCallback(
    (id: string) => {
      void navigate({
        ...organizationInvoice(organizationSlug, id),
        search: from ? { from } : {},
        replace: true,
      });
    },
    [from, navigate, organizationSlug],
  );

  const invoice = useDialogRouteRecord({
    id: invoiceId,
    queryKey: detailKey,
    fetchRecord: fetchInvoice,
    recordLabel: t(INVOICE_DRAWER_KEYS.record, { ns: INVOICE_DRAWER_NS }),
    onMissing: close,
  });

  const isCreate = invoiceId === undefined && CREATE_PATH.test(pathname);
  const prefill = validateInvoiceCreateSearch(search);
  const mayCreate = canPayment(access, 'payment:create');
  const createRefused = isCreate && access.isResolved && !mayCreate;
  // "Copy invoice": the invoice it copies, read once the member may create
  // one; one that is gone closes with the not-found toast.
  const source = useDialogRouteRecord({
    id: isCreate && mayCreate ? prefill.copyOf : undefined,
    queryKey: detailKey,
    fetchRecord: fetchInvoice,
    recordLabel: t(INVOICE_DRAWER_KEYS.record, { ns: INVOICE_DRAWER_NS }),
    onMissing: close,
  });
  const refusedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!createRefused || refusedFor.current === pathname) return;
    refusedFor.current = pathname;
    notify.info(t(ERRORS_KEYS.api.http403, { ns: ERRORS_NS }));
    close();
  }, [createRefused, pathname, close, t]);

  const state = { close, openEdit, openPreview };
  if (invoiceId !== undefined) {
    if (!invoice.isOpen) return { dialog: { kind: 'none' }, ...state };
    const kind = EDIT_PATH.test(pathname) ? 'edit' : 'preview';
    const read: InvoiceRead = {
      invoiceId,
      detail: invoice.record,
      failure: invoice.failure,
    };
    return { dialog: { kind, ...read }, ...state };
  }
  if (isCreate && !createRefused) {
    return { dialog: createDialog(prefill, source), ...state };
  }
  return { dialog: { kind: 'none' }, ...state };
}

/** New invoice — a copy (`?copyOf=`) only once the invoice it copies is read. */
function createDialog(
  prefill: InvoiceCreateSearch,
  source: DialogRouteRecord<InvoiceDetail>,
): InvoicesDialogRoute {
  if (prefill.copyOf === undefined) return { kind: 'create', prefill };
  if (source.record) return { kind: 'create', prefill, source: source.record };
  if (!source.isOpen) return { kind: 'none' };
  return {
    kind: 'copy',
    invoiceId: prefill.copyOf,
    detail: undefined,
    failure: source.failure,
  };
}
