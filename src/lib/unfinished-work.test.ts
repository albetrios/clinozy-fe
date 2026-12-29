import { afterEach, describe, expect, it } from 'vitest';

import { hasUnfinishedWork, holdUnfinishedWork } from './unfinished-work.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('hasUnfinishedWork', () => {
  it('is false on a page with nothing open', () => {
    document.body.innerHTML = '<input value="a search" /><button>New</button>';
    expect(hasUnfinishedWork()).toBe(false);
  });

  it('is true while a field is focused', () => {
    document.body.innerHTML = '<input />';
    document.querySelector('input')?.focus();
    expect(hasUnfinishedWork()).toBe(true);
  });

  it.each(['sheet-content', 'drawer-content', 'alert-dialog-content', 'photo-viewer'])(
    'is true while a %s holds a form, and false once it closes',
    (slot) => {
      document.body.innerHTML = `<div data-slot="${slot}" data-state="open"><input /></div>`;
      expect(hasUnfinishedWork()).toBe(true);
      document.querySelector('div')?.setAttribute('data-state', 'closed');
      expect(hasUnfinishedWork()).toBe(false);
    },
  );

  it.each([
    ['a text area', '<textarea></textarea>'],
    ['a choice', '<button role="radio"></button>'],
    ['a tick box', '<button role="checkbox"></button>'],
    ['folded step cards', '<button data-slot="accordion-trigger"></button>'],
  ])('knows a form by %s', (_name, control) => {
    document.body.innerHTML = `<div data-slot="sheet-content">${control}</div>`;
    expect(hasUnfinishedWork()).toBe(true);
  });

  it.each([
    [
      'the command palette',
      '<div data-slot="dialog-overlay"></div><div data-slot="dialog-content"><input /></div>',
    ],
    ['a popover', '<div data-slot="popover-content"><input /></div>'],
    ['a menu sheet', '<div data-slot="drawer-content"><a href="/">Leads</a></div>'],
    [
      'a plain question',
      '<div data-slot="alert-dialog-content"><button>Yes</button></div>',
    ],
  ])('%s left open holds nothing', (_name, html) => {
    document.body.innerHTML = html;
    expect(hasUnfinishedWork()).toBe(false);
  });

  it('is true under a hold until every hold is released, each once', () => {
    const releaseFirst = holdUnfinishedWork();
    const releaseSecond = holdUnfinishedWork();
    releaseFirst();
    releaseFirst();
    expect(hasUnfinishedWork()).toBe(true);
    releaseSecond();
    expect(hasUnfinishedWork()).toBe(false);
  });

  it('is false on the boot splash, where nothing was typed yet', () => {
    document.body.innerHTML = '<div id="app-splash"></div>';
    const release = holdUnfinishedWork();
    expect(hasUnfinishedWork()).toBe(false);
    release();
  });
});
