import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils.ts';
import { localDateOf } from '@/shared/api/app/app-time.ts';
import type {
  PatientFile,
  PatientNextVisit,
} from '@/shared/api/app/patient-file-contracts.ts';
import { APP_KEYS, APP_NS } from '@/shared/app/app.constants.ts';
import { SkeletonBar } from '@/shared/components/SkeletonRows/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { useInvoiceTotals } from '@/shared/hooks/useInvoices/index.ts';
import { useLocaleFormat } from '@/shared/hooks/useLocaleFormat/index.ts';
import { useOwnBranchesOnly } from '@/shared/hooks/useOwnBranchesOnly/index.ts';
import { useRupeeFormat } from '@/shared/hooks/useRupeeFormat/index.ts';
import {
  Calendar,
  ChevronRight,
  Eye,
  EyeOff,
  MessageSquare,
  Wallet,
} from '@/shared/icons/index.ts';

import { feedbackCountsText, reviewCountText } from '../../shared/patient-feedback.ts';
import { useVisitWhen } from '../../shared/patient-visit.ts';
import { PATIENT_RAIL_KEYS, PATIENT_RAIL_NS } from './patient-rail.constants.ts';

const K = PATIENT_RAIL_KEYS;

/** What the Up next cards open — each hidden when the member can't. */
export interface RailUpNextActions {
  /** "Reschedule" the next visit, or "Book" one. */
  onBook?: (nextVisit: PatientNextVisit | null) => void;
  /** "Collect" → Receive payment for her (`payment:create`). */
  onCollect?: () => void;
  /**
   * The Feedback row → the section with the member's Feedback card: Clinical notes, or the Overview
   * for a member who logs reviews but may not open Clinical notes (bug 165, VC9).
   */
  onFeedback?: () => void;
}

/** What the rail's money card needs — given only to a member who sees billing (Q-F1). */
export interface RailMoney {
  /** The file's money mask (Q-F4) and its toggle — the due card's eye. */
  masked: boolean;
  onToggleMasked: () => void;
}

/** A 28px card button: outline (Reschedule / Book) or primary (Collect). */
function CardButton({
  primary = false,
  onClick,
  children,
  testId,
}: {
  primary?: boolean;
  onClick: () => void;
  children: ReactNode;
  testId: string;
}) {
  return (
    <Button
      type="button"
      variant={primary ? 'default' : 'outline'}
      size="xs"
      onClick={onClick}
      data-testid={testId}
      className={cn(
        'text-xs',
        !primary && 'bg-card text-foreground hover:bg-muted shadow-none',
      )}
    >
      {children}
    </Button>
  );
}

/**
 * The next visit (H:723): a 44px date tile, when and what, Reschedule — or "Not booked" and Book.
 * The booking's own read says no word of branches, so with none the bookings' list is asked whether
 * it is over the reader's branches only: then "Not booked at your branch" (bug 72).
 */
function NextVisitCard({
  visit,
  contactId,
  onBook,
}: {
  visit: PatientNextVisit | null;
  contactId: string;
  onBook?: RailUpNextActions['onBook'];
}) {
  const { t } = useTranslation(PATIENT_RAIL_NS);
  const { formatDate } = useLocaleFormat();
  const when = useVisitWhen();
  const { ownBranchesOnly, isPending } = useOwnBranchesOnly(
    visit ? null : { list: 'appointments', contactId },
  );
  if (isPending) return <SkeletonBar shape="field" className="h-15 rounded-xl" />;
  const none = {
    title: t(ownBranchesOnly ? K.notBookedAtYourBranch : K.notBooked),
    sub: ownBranchesOnly ? null : t(K.noUpcoming),
  };
  const sub = visit ? visit.serviceLabel : none.sub;
  const date = visit ? localDateOf(visit.date) : null;
  return (
    <div
      data-slot="rail-next-visit"
      className="bg-card flex items-center gap-2.5 rounded-xl border p-2"
    >
      <span className="bg-channel-call-tint text-tone-sky-foreground flex size-11 flex-none flex-col items-center justify-center rounded-lg leading-none">
        {date ? (
          <>
            <span className="text-[length:calc(var(--text-sm)*17/14)] font-semibold tabular-nums">
              {formatDate(date, { day: 'numeric' }, { civilDay: true })}
            </span>
            <span className="mt-0.5 text-[length:calc(var(--text-xs)*19/24)] font-semibold tracking-[0.06em] uppercase">
              {formatDate(date, { month: 'short' }, { civilDay: true })}
            </span>
          </>
        ) : (
          <Calendar aria-hidden="true" className="size-4" />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        {/* A moment alone on its line reads in its own direction (today's bare time too). */}
        <span
          dir="auto"
          className={cn(
            'text-body [text-align:match-parent] font-semibold',
            sub && 'truncate',
          )}
        >
          {visit ? when(visit) : none.title}
        </span>
        {sub ? (
          <span dir="auto" className="text-muted-foreground truncate text-xs">
            {sub}
          </span>
        ) : null}
      </span>
      {onBook ? (
        <CardButton onClick={() => onBook(visit)} testId="patient-rail-book">
          {t(visit ? K.reschedule : K.book)}
        </CardButton>
      ) : null}
    </div>
  );
}

/**
 * What she owes (H:724), the server's over every invoice of hers (`meta.due_total`; one cached
 * read shared with the Billing card): "₹ ••••" with its eye while the file is masked, and
 * Collect; "All paid · nothing due" when nothing is — for a member of some branches "Nothing due at
 * your branch", and the amount marked as theirs (bug 72). A bar while it loads; nothing when the read
 * fails — the file's Invoices and Billing card say so, with Retry.
 */
function RailDue({
  patientId,
  money,
  onCollect,
}: {
  patientId: string;
  money: RailMoney;
  onCollect?: () => void;
}) {
  const { t } = useTranslation(PATIENT_RAIL_NS);
  const formatRupees = useRupeeFormat();
  const totals = useInvoiceTotals({ patientId });
  if (totals.isPending) return <SkeletonBar shape="field" className="h-14 rounded-xl" />;
  if (!totals.data) return null;
  const { due, ownBranchesOnly = false } = totals.data;
  if (due <= 0) {
    return (
      <div
        data-testid="patient-rail-all-paid"
        className="text-tone-sage-foreground flex items-center gap-1.5 px-1 text-xs"
      >
        <span aria-hidden="true" className="bg-success size-1.5 rounded-full" />
        {t(ownBranchesOnly ? K.nothingDueAtYourBranch : K.allPaid)}
      </div>
    );
  }
  const { masked, onToggleMasked } = money;
  const eyeLabel = t(masked ? K.showAmount : K.hideAmount);
  const Eyes = masked ? Eye : EyeOff;
  return (
    <div
      data-slot="rail-due"
      className="bg-card border-destructive-border flex items-center gap-2.5 rounded-xl border p-2"
    >
      <span className="bg-tone-blush text-tone-blush-foreground flex size-11 flex-none items-center justify-center rounded-lg">
        <Wallet aria-hidden="true" className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1">
        <span
          dir="auto"
          data-testid="patient-rail-due"
          className="text-body font-semibold tabular-nums"
        >
          {masked ? t(K.maskedAmount) : formatRupees(due)}
        </span>
        <button
          type="button"
          onClick={onToggleMasked}
          aria-label={eyeLabel}
          aria-pressed={!masked}
          title={eyeLabel}
          data-testid="patient-rail-due-eye"
          className="text-muted-foreground hover:bg-foreground/5 hover:text-foreground flex size-5.5 flex-none items-center justify-center rounded-md transition-colors"
        >
          <Eyes aria-hidden="true" className="size-3.5" />
        </button>
        {ownBranchesOnly ? (
          <span className="text-caption text-muted-foreground basis-full">
            {t(K.atYourBranch)}
          </span>
        ) : null}
      </span>
      {onCollect ? (
        <CardButton primary onClick={onCollect} testId="patient-rail-collect">
          {t(K.collect)}
        </CardButton>
      ) : null}
    </div>
  );
}

/**
 * The Feedback row (H:725): how the patient feels, or their last review; opens the member's
 * Feedback card. `reviewsOnly` — a member who holds the review codes but reads no medical detail
 * (Marketing, bug 165): the last review and the review count, nothing of how the patient feels
 * nor how many check-ins (PF26).
 */
function FeedbackRow({
  file,
  reviewsOnly,
  onFeedback,
}: {
  file: PatientFile;
  reviewsOnly: boolean;
  onFeedback?: () => void;
}) {
  const { t } = useTranslation([PATIENT_RAIL_NS, APP_NS]);
  const { feedback } = file;
  const feel = reviewsOnly ? null : feedback.feel;
  const worse = feel === 'worse';
  const feedbackValue = (() => {
    if (feel) {
      const feelText = t(APP_KEYS.checkInFeels[feel], { ns: APP_NS });
      return feedback.score === null
        ? feelText
        : t(K.feedbackScore, { feel: feelText, score: feedback.score });
    }
    if (feedback.review) {
      return t(K.feedbackReview, {
        rating: feedback.review.rating ?? 0,
        source: t(APP_KEYS.reviewSources[feedback.review.source], { ns: APP_NS }),
      });
    }
    return t(K.noFeedback);
  })();

  return (
    <button
      type="button"
      onClick={onFeedback}
      disabled={!onFeedback}
      data-testid="patient-rail-feedback"
      data-slot="rail-feedback"
      className="bg-card hover:bg-muted flex items-center gap-2.5 rounded-xl border py-2 ps-2 pe-2.5 text-start transition-colors disabled:pointer-events-none"
    >
      <span
        className={cn(
          'flex size-8 flex-none items-center justify-center rounded-lg',
          worse
            ? 'bg-tone-blush text-tone-blush-foreground'
            : 'bg-tone-sage text-tone-sage-foreground',
        )}
      >
        <MessageSquare aria-hidden="true" className="size-3.75" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col leading-[1.3]">
        <span className="text-caption text-muted-foreground">{t(K.feedback)}</span>
        <span className="text-body truncate leading-[1.3] font-semibold">
          {feedbackValue}
        </span>
        <span className="text-caption text-muted-foreground truncate">
          {reviewsOnly
            ? reviewCountText(t, feedback.reviews)
            : feedbackCountsText(t, feedback)}
        </span>
      </span>
      {onFeedback ? (
        <ChevronRight
          aria-hidden="true"
          className="text-disabled size-3.5 flex-none rtl:-scale-x-100"
        />
      ) : null}
    </button>
  );
}

/**
 * The rail's fixed bottom (H:722–726; `patient-file.md:22`): the next visit, for a member who reads
 * the bookings — the server answers anyone else none, which is not "Not booked"; what she owes or
 * "All paid · nothing due", for a member who sees billing (`money`); the Feedback row, for a member
 * who reads medical details — how a patient feels is one (PF26) — and, its reviews only, for one who
 * holds the review codes (`readsReviews`, bug 165). Nothing at all when none of them is
 * the member's. What the clinic holds to give back has no read for a patient yet (the pending
 * credits' `left_amount` would be summed here — G-P8).
 */
export function RailUpNext({
  file,
  readsVisits,
  readsMedical,
  readsReviews = false,
  actions,
  money,
}: {
  file: PatientFile;
  readsVisits: boolean;
  readsMedical: boolean;
  /** The member holds the review codes — without medical details, the row shows reviews only. */
  readsReviews?: boolean;
  actions: RailUpNextActions;
  /** The money card's mask — absent for a member who does not see billing. */
  money?: RailMoney;
}) {
  const { t } = useTranslation(PATIENT_RAIL_NS);
  // No heading over nothing.
  const showsFeedback = readsMedical || readsReviews;
  if (!readsVisits && !money && !showsFeedback) return null;
  return (
    <section
      aria-label={t(K.upNext)}
      className="bg-canvas relative flex flex-none flex-col gap-2 border-t px-3.5 pt-3 pb-3.5"
    >
      <span className="text-micro text-muted-foreground font-semibold tracking-wider uppercase">
        {t(K.upNext)}
      </span>
      {readsVisits ? (
        <NextVisitCard
          visit={file.nextVisit}
          contactId={file.patient.contactId}
          onBook={actions.onBook}
        />
      ) : null}
      {money ? (
        <RailDue
          patientId={file.patient.id}
          money={money}
          onCollect={actions.onCollect}
        />
      ) : null}
      {showsFeedback ? (
        <FeedbackRow
          file={file}
          reviewsOnly={!readsMedical}
          onFeedback={actions.onFeedback}
        />
      ) : null}
    </section>
  );
}
