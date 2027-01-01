import '@testing-library/jest-dom/vitest';
import '@/lib/i18n/i18n.ts';

import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { configure } from '@testing-library/react';
import { beforeAll, beforeEach, expect, vi } from 'vitest';
import * as matchers from 'vitest-axe/matchers';

import { ensureLocale } from '@/lib/i18n/load-namespace.ts';
import type { AppPreferences } from '@/shared/api/app/preferences-api.ts';

import { resetPreferencesDouble } from './app-shell-doubles.ts';

expect.extend(matchers);

// The hook tests spawn the real hooks against this checkout: their telemetry goes to a scratch
// file, never the real agent-os/hooks/.telemetry.log (agent-os/hooks/_fe-telemetry.mjs).
process.env.HOOK_TELEMETRY_LOG ??= join(
  tmpdir(),
  `clinozy-fe-test-telemetry-${process.pid}.log`,
);

// How long `findBy*` / `waitFor` wait before failing. Testing Library's 1s default is tight for a
// route island's first, cold lazy load when the whole suite runs four workers beside a build (the
// pre-push run): first opens took 1.5–1.6s there — Day close's gate, the booking drawer's slot
// pick — and passed 3 of 3 alone. A real failure still fails; it takes up to 5s to say so.
configure({ asyncUtilTimeout: 5000 });

beforeAll(async () => {
  await ensureLocale('en');
});

// The clinic shell's server reads — the member's branches and preferences — as doubles, so no
// component test reaches for HTTP (app-shell-doubles.ts). Each test starts on the defaults.
vi.mock('@/shared/api/app/preferences-api.ts', async (importOriginal) => {
  const actual = await importOriginal<{
    DEFAULT_APP_PREFERENCES: AppPreferences;
  }>();
  const { preferencesDouble } = await import('./app-shell-doubles.ts');
  return { ...actual, ...preferencesDouble(actual.DEFAULT_APP_PREFERENCES) };
});
vi.mock('@/shared/api/app/branches-api.ts', async (importOriginal) => {
  const actual = await importOriginal<object>();
  const { fixtureActiveBranches } = await import('./app-shell-doubles.ts');
  return { ...actual, fetchActiveBranches: fixtureActiveBranches };
});
vi.mock('@/shared/api/app/directory-api.ts', async (importOriginal) => {
  const actual = await importOriginal<object>();
  const { fixtureRoleDirectory } = await import('./app-shell-doubles.ts');
  return { ...actual, fetchRoleDirectory: fixtureRoleDirectory };
});
beforeEach(() => {
  resetPreferencesDouble();
});

// jsdom >= 30.1 parks the focus pointer on the Document when the focused node is
// removed (Node-impl `_removingSteps`), where 30.0 reset it to nothing. The next
// `.focus()` then sees a truthy "previously focused" value and fires `blur` on it —
// and the focus-event target adjustment rewrites a Document target to the **window**.
// Radix Menu and Select both close on `window` blur ("the browser tab lost focus"), so
// from the second render onwards in a file every dropdown shut itself the instant its
// content auto-focused. Reset the pointer before each test: focusing then blurring a
// throwaway element is the only public path back to "nothing focused" (`document.body`
// is not a focusable area in jsdom, so blurring it is a no-op).
beforeEach(() => {
  const focusReset = document.createElement('button');
  document.body.append(focusReset);
  focusReset.focus();
  focusReset.blur();
  focusReset.remove();
});

// jsdom >= 31 computes real styles, so a stylesheet's `animation-name` (vaul injects
// `slideToBottom` / `fadeOut` for a closing drawer) now reaches Radix Presence, which then
// waits for an `animationend` that jsdom never fires: closed dialogs and drawers stayed
// mounted forever. Tests assert what is shown, not motion, so no animation ever runs here.
const noAnimations = document.createElement('style');
noAnimations.textContent = '*, *::before, *::after { animation-name: none !important; }';
document.head.append(noAnimations);

// jsdom does not implement matchMedia — required by useThemeStore
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
});

// jsdom does not implement ResizeObserver — required by some Radix primitives
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

// jsdom does not implement IntersectionObserver — required by the load-more sentinel
class IntersectionObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
globalThis.IntersectionObserver ??=
  IntersectionObserverStub as unknown as typeof IntersectionObserver;

// input-otp uses elementFromPoint for focus management — stub in jsdom.
if (typeof document.elementFromPoint !== 'function') {
  document.elementFromPoint = () => null;
}

// Radix Select relies on pointer capture + scrollIntoView — stub in jsdom.
if (typeof Element.prototype.hasPointerCapture !== 'function') {
  Element.prototype.hasPointerCapture = () => false;
}
if (typeof Element.prototype.setPointerCapture !== 'function') {
  Element.prototype.setPointerCapture = () => {};
}
if (typeof Element.prototype.releasePointerCapture !== 'function') {
  Element.prototype.releasePointerCapture = () => {};
}
if (typeof Element.prototype.scrollIntoView !== 'function') {
  Element.prototype.scrollIntoView = () => {};
}

// jsdom has no canvas: `getContext('2d')` returns null. axe's label-content-name-mismatch (WCAG
// 2.5.3 Label in Name; on by default since axe-core 4.14) measures each text on a canvas to tell
// an icon-font ligature from a word, so without one it errors and reports "incomplete" — which
// `toHaveNoViolations()` lets through, and an aria-label that dropped its control's visible text
// passed every component test while the e2e scan against the backend failed. This 2D context
// measures every character 7.5px wide (the width `measureTextWidth` assumes without a canvas, so
// fit-tabs reads the same) and inks every pixel, so no text reads as a ligature and the rule
// decides. jsdom has no CSS either: `sr-only` and `hidden` text counts as visible here.
const plainTextCanvasContext = (canvas: HTMLCanvasElement) => ({
  canvas,
  font: '',
  textAlign: 'start',
  textBaseline: 'alphabetic',
  measureText: (text: string) => ({ width: text.length * 7.5 }),
  fillText: () => {},
  clearRect: () => {},
  getImageData: (_x: number, _y: number, width: number, height: number) => ({
    data: new Uint8ClampedArray(Math.max(1, width * height * 4)).fill(255),
  }),
});
Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
  configurable: true,
  writable: true,
  value: function getContext(this: HTMLCanvasElement) {
    return plainTextCanvasContext(this);
  },
});
