import type * as SentryReact from '@sentry/react';

import { scrubSensitiveUrl } from '@/lib/telemetry-scrub.ts';

/** The parts of a violation both browser APIs carry, under one name each. */
interface CspViolation {
  disposition: string;
  directive: string;
  blocked: string;
  sourceFile: string;
  line: number | null;
}

/** `CSPViolationReportBody`, which TypeScript's DOM library does not declare. */
interface CspViolationReportBody {
  disposition?: string;
  effectiveDirective?: string;
  blockedURL?: string | null;
  sourceFile?: string | null;
  lineNumber?: number | null;
}

/** A page stops reporting after this many different violations, so one page cannot spend the quota. */
export const MAX_CSP_REPORTS_PER_PAGE = 10;

/** Scripts and styles a browser extension adds to the page: blocked, and nothing of ours. */
const BROWSER_EXTENSION = /^(?:chrome|moz|safari|safari-web|ms-browser)-extension\b/;

/** What was blocked, without its path or query: an origin, or the browser's keyword (`inline`). */
function blockedSource(blocked: string): string {
  if (!URL.canParse(blocked)) return blocked || 'unknown';
  const { origin, protocol } = new URL(blocked);
  return origin === 'null' ? protocol : origin;
}

/**
 * Report to Sentry what the enforced Content-Security-Policy blocks in this page: a script an
 * attacker injected, or an origin a release forgot to allow.
 *
 * Reported from the page, not through the header's `report-uri`: a browser's own report carries
 * the page's full address, and ours can hold a sign-in code, an invitation token or a patient
 * search. Here the page address passes the same scrubbing as every other event.
 *
 * - `ReportingObserver` (buffered) also returns violations from before Sentry loaded; the
 *   `securitypolicyviolation` event covers browsers without it. A violation both deliver, or one
 *   repeated in the page, is reported once.
 * - The report-only Trusted Types policy is skipped: it fires on ordinary page loads.
 *
 * @returns Stops the reporting.
 */
export function reportCspViolations(
  Sentry: Pick<typeof SentryReact, 'captureMessage'>,
): () => void {
  const reported = new Set<string>();

  function report(violation: CspViolation): void {
    if (violation.disposition !== 'enforce') return;
    if (
      BROWSER_EXTENSION.test(violation.blocked) ||
      BROWSER_EXTENSION.test(violation.sourceFile)
    )
      return;
    const blocked = blockedSource(violation.blocked);
    const key = `${violation.directive} ${blocked}`;
    if (reported.has(key) || reported.size >= MAX_CSP_REPORTS_PER_PAGE) return;
    reported.add(key);
    Sentry.captureMessage(`CSP blocked ${blocked} (${violation.directive})`, {
      level: 'warning',
      fingerprint: ['csp-violation', violation.directive, blocked],
      tags: { csp_directive: violation.directive },
      extra: {
        source_file: scrubSensitiveUrl(violation.sourceFile),
        line: violation.line,
      },
    });
  }

  const onViolation = (event: SecurityPolicyViolationEvent) =>
    report({
      disposition: event.disposition,
      directive: event.effectiveDirective,
      blocked: event.blockedURI,
      sourceFile: event.sourceFile,
      line: event.lineNumber,
    });
  document.addEventListener('securitypolicyviolation', onViolation);

  let observer: ReportingObserver | undefined;
  if ('ReportingObserver' in globalThis) {
    observer = new ReportingObserver(
      (reports) => {
        for (const { body } of reports) {
          const violation = body as CspViolationReportBody | null;
          report({
            disposition: violation?.disposition ?? '',
            directive: violation?.effectiveDirective ?? 'unknown',
            blocked: violation?.blockedURL ?? '',
            sourceFile: violation?.sourceFile ?? '',
            line: violation?.lineNumber ?? null,
          });
        }
      },
      { types: ['csp-violation'], buffered: true },
    );
    observer.observe();
  }

  return () => {
    document.removeEventListener('securitypolicyviolation', onViolation);
    observer?.disconnect();
  };
}
