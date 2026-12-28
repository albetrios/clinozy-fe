import { afterEach, describe, expect, it, vi } from 'vitest';

import { MAX_CSP_REPORTS_PER_PAGE, reportCspViolations } from './csp-violations.ts';

const captureMessage = vi.fn();
let stop: (() => void) | undefined;

const INLINE_SCRIPT = {
  disposition: 'enforce',
  effectiveDirective: 'script-src-elem',
  blockedURI: 'inline',
  sourceFile: 'https://app.example.com/patients?q=Priya',
  lineNumber: 12,
};

/** jsdom has no `SecurityPolicyViolationEvent`: a plain event with its fields. */
function violate(overrides: Partial<typeof INLINE_SCRIPT> = {}) {
  document.dispatchEvent(
    Object.assign(new Event('securitypolicyviolation'), INLINE_SCRIPT, overrides),
  );
}

function start() {
  stop = reportCspViolations({ captureMessage });
}

afterEach(() => {
  stop?.();
  stop = undefined;
  captureMessage.mockReset();
  vi.unstubAllGlobals();
});

describe('reportCspViolations', () => {
  it('reports a blocked inline script, without the page query', () => {
    start();
    violate();
    expect(captureMessage).toHaveBeenCalledExactlyOnceWith(
      'CSP blocked inline (script-src-elem)',
      {
        level: 'warning',
        fingerprint: ['csp-violation', 'script-src-elem', 'inline'],
        tags: { csp_directive: 'script-src-elem' },
        extra: { source_file: 'https://app.example.com/patients', line: 12 },
      },
    );
  });

  it('names a blocked address by its origin only', () => {
    start();
    violate({ blockedURI: 'https://evil.example/steal?token=abc' });
    expect(captureMessage.mock.calls[0]?.[0]).toBe(
      'CSP blocked https://evil.example (script-src-elem)',
    );
    expect(JSON.stringify(captureMessage.mock.calls)).not.toContain('abc');
  });

  it('reports a repeated violation once', () => {
    start();
    violate();
    violate();
    expect(captureMessage).toHaveBeenCalledTimes(1);
  });

  it(`stops after ${MAX_CSP_REPORTS_PER_PAGE} different violations in a page`, () => {
    start();
    for (let index = 0; index < MAX_CSP_REPORTS_PER_PAGE + 5; index += 1)
      violate({ blockedURI: `https://host-${index}.example/x.js` });
    expect(captureMessage).toHaveBeenCalledTimes(MAX_CSP_REPORTS_PER_PAGE);
  });

  it.each([
    ['the report-only Trusted Types policy', { disposition: 'report' }],
    ['a script of a browser extension', { sourceFile: 'chrome-extension' }],
    ['a file of a browser extension', { blockedURI: 'moz-extension://id/inject.js' }],
  ])('skips %s', (_name, overrides) => {
    start();
    violate(overrides);
    expect(captureMessage).not.toHaveBeenCalled();
  });

  it('reports what was blocked before it started, once, and disconnects', () => {
    const disconnect = vi.fn();
    const observe = vi.fn();
    const created: {
      deliver?: (reports: { body: unknown }[]) => void;
      options?: unknown;
    } = {};
    vi.stubGlobal(
      'ReportingObserver',
      class {
        observe = observe;
        disconnect = disconnect;
        constructor(deliver: typeof created.deliver, options: unknown) {
          Object.assign(created, { deliver, options });
        }
      },
    );
    start();
    expect(created.options).toEqual({ types: ['csp-violation'], buffered: true });
    expect(observe).toHaveBeenCalledOnce();
    const { blockedURI: blockedURL, ...body } = INLINE_SCRIPT;
    created.deliver?.([{ body: { ...body, blockedURL } }, { body: null }]);
    violate();
    expect(captureMessage).toHaveBeenCalledTimes(1);

    stop?.();
    expect(disconnect).toHaveBeenCalledOnce();
    violate({ blockedURI: 'eval' });
    expect(captureMessage).toHaveBeenCalledTimes(1);
  });
});
