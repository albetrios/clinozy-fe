import { describe, expect, it } from 'vitest';

import { notificationLinkTarget, pageLinkLocation } from './notification-link.ts';

const ORIGIN = 'https://app.clinozy.test';

function target(href: string | null, organizationSlug: string | null = 'acme') {
  return notificationLinkTarget({ href, origin: ORIGIN, organizationSlug });
}

const page = (href: string) => ({ kind: 'page', href });
const settings = (hash: string) => ({ kind: 'settings', hash });

describe('notificationLinkTarget — a link that names its clinic', () => {
  it.each([
    '/organization/acme/patients/con_k3m9x2p7q4w8z1r5t6y0u',
    '/organization/acme/today#settings/organization/members',
    '/organization/acme/tasks?tab=mine#top',
    '/organization/beta/today',
  ])('opens %s in the app as it is', (path) => {
    expect(target(`${ORIGIN}${path}`)).toEqual(page(path));
  });

  it('opens a same-origin link outside a clinic as it is', () => {
    expect(target(`${ORIGIN}/organization`, null)).toEqual(page('/organization'));
  });

  it.each([
    // A deploy preview, a local website against the hosted API, www against the apex.
    'https://deploy-preview-12--clinozy.netlify.app/organization/acme/today?x=1#y',
    'http://localhost:5173/organization/acme/today?x=1#y',
    'https://www.app.clinozy.test/organization/acme/today?x=1#y',
  ])('opens %s here, by its path alone', (href) => {
    expect(target(href)).toEqual(page('/organization/acme/today?x=1#y'));
  });
});

describe('notificationLinkTarget — a bare path', () => {
  it.each([
    ['/settings/members', 'settings/organization/members'],
    ['/settings/members/', 'settings/organization/members'],
    ['/billing', 'settings/account/billing'],
  ])('opens %s as Settings over the page already open', (href, hash) => {
    expect(target(href)).toEqual(settings(hash));
    expect(target(href, null)).toEqual(settings(hash));
  });

  it.each([
    ['/tasks', '/organization/acme/tasks'],
    ['/patients/con_1?tab=files', '/organization/acme/patients/con_1?tab=files'],
    [`${ORIGIN}/leads`, '/organization/acme/leads'],
  ])('opens %s in the open clinic as %s', (href, expected) => {
    expect(target(href)).toEqual(page(expected));
  });

  it('opens no room when no clinic is open', () => {
    expect(target('/tasks', null)).toBeNull();
  });
});

describe('notificationLinkTarget — what is never followed', () => {
  it('opens nothing for a notice without a link', () => {
    expect(target(null)).toBeNull();
    expect(target('')).toBeNull();
  });

  it.each([
    'https://elsewhere.test/promo',
    'https://elsewhere.test/settings/members',
    'https://elsewhere.test/organization',
    'https://elsewhere.test/organizations/acme',
    '//elsewhere.test/tasks',
    '/\\elsewhere.test/tasks',
    '/\t/elsewhere.test',
    'javascript:alert(1)',
    'data:text/html,<p>hi</p>',
    'mailto:someone@elsewhere.test',
    'ftp://elsewhere.test/organization/acme/today',
  ])('does not follow %s', (href) => {
    expect(target(href)).toBeNull();
  });

  it('does not follow a same-origin link whose path would leave the origin', () => {
    expect(target(`${ORIGIN}//elsewhere.test/x`)).toBeNull();
  });
});

describe('pageLinkLocation', () => {
  it('splits a page href into the router’s path, parsed search and hash', () => {
    expect(
      pageLinkLocation('/organization/acme/tasks?tab=mine&page=2#settings/x'),
    ).toEqual({
      to: '/organization/acme/tasks',
      search: { tab: 'mine', page: 2 },
      hash: 'settings/x',
    });
  });

  it('leaves no hash when the href has none', () => {
    expect(pageLinkLocation('/organization/acme/today')).toEqual({
      to: '/organization/acme/today',
      search: {},
      hash: undefined,
    });
  });
});
