import { render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type LoadMoreOptions,
  type LoadMorePaging,
  useLoadMoreSentinel,
} from './useLoadMoreSentinel.ts';

/** The observers the hook made, each with the callback it reports through. */
const observers: {
  callback: IntersectionObserverCallback;
  options: IntersectionObserverInit | undefined;
  disconnected: boolean;
}[] = [];
const original = globalThis.IntersectionObserver;

beforeEach(() => {
  observers.length = 0;
  globalThis.IntersectionObserver = class {
    constructor(
      callback: IntersectionObserverCallback,
      options?: IntersectionObserverInit,
    ) {
      observers.push({ callback, options, disconnected: false });
    }
    observe() {}
    unobserve() {}
    disconnect() {
      const last = observers.at(-1);
      if (last) last.disconnected = true;
    }
  } as unknown as typeof IntersectionObserver;
});
afterEach(() => {
  globalThis.IntersectionObserver = original;
});

function List(paging: LoadMorePaging) {
  const sentinel = useRef<HTMLDivElement>(null);
  useLoadMoreSentinel(sentinel, paging);
  return <div ref={sentinel} />;
}

function ScrolledList({ root, ...paging }: LoadMorePaging & LoadMoreOptions) {
  const sentinel = useRef<HTMLDivElement>(null);
  useLoadMoreSentinel(sentinel, paging, { root });
  return <div ref={sentinel} />;
}

const intersect = (isIntersecting: boolean) =>
  observers
    .at(-1)
    ?.callback(
      [{ isIntersecting } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    );

/** The hook's margin past the end of its root (`LOAD_MORE_ROOT_MARGIN`). */
const LOAD_MORE_ROOT_MARGIN = '0px 0px 160px 0px';

describe('useLoadMoreSentinel (D7)', () => {
  it('loads the next page when the end of the list scrolls into view', () => {
    const fetchNextPage = vi.fn();
    render(<List hasNextPage isFetchingNextPage={false} fetchNextPage={fetchNextPage} />);
    intersect(false);
    expect(fetchNextPage).not.toHaveBeenCalled();
    intersect(true);
    expect(fetchNextPage).toHaveBeenCalledOnce();
  });

  it('watches nothing while a page loads or when there is none left', () => {
    const fetchNextPage = vi.fn();
    const { rerender } = render(
      <List hasNextPage isFetchingNextPage fetchNextPage={fetchNextPage} />,
    );
    expect(observers).toHaveLength(0);
    rerender(
      <List
        hasNextPage={false}
        isFetchingNextPage={false}
        fetchNextPage={fetchNextPage}
      />,
    );
    expect(observers).toHaveLength(0);
  });

  it('watches afresh once a page lands — a short list re-checks itself', () => {
    const fetchNextPage = vi.fn();
    const { rerender } = render(
      <List hasNextPage isFetchingNextPage={false} fetchNextPage={fetchNextPage} />,
    );
    rerender(<List hasNextPage isFetchingNextPage fetchNextPage={fetchNextPage} />);
    expect(observers[0]?.disconnected).toBe(true);
    rerender(
      <List hasNextPage isFetchingNextPage={false} fetchNextPage={fetchNextPage} />,
    );
    expect(observers).toHaveLength(2);
  });

  it('watches the viewport, with the margin past its end, when no scroller is given', () => {
    render(<List hasNextPage isFetchingNextPage={false} fetchNextPage={vi.fn()} />);
    expect(observers[0]?.options).toEqual({
      root: null,
      rootMargin: LOAD_MORE_ROOT_MARGIN,
    });
  });

  it('treats a root forwarded as undefined as left out, and watches the viewport', () => {
    render(
      <ScrolledList
        root={undefined}
        hasNextPage
        isFetchingNextPage={false}
        fetchNextPage={vi.fn()}
      />,
    );
    expect(observers[0]?.options).toEqual({
      root: null,
      rootMargin: LOAD_MORE_ROOT_MARGIN,
    });
  });

  it("watches inside the list's own scroller, so a sub-pixel gap at its end still loads", () => {
    const root = scroller({ scrollHeight: 900, clientHeight: 600 });
    const fetchNextPage = vi.fn();
    render(
      <ScrolledList
        root={root}
        hasNextPage
        isFetchingNextPage={false}
        fetchNextPage={fetchNextPage}
      />,
    );
    expect(observers[0]?.options).toEqual({ root, rootMargin: LOAD_MORE_ROOT_MARGIN });
    intersect(true);
    expect(fetchNextPage).toHaveBeenCalledOnce();
  });

  it('waits for the scroller to mount before watching', () => {
    const fetchNextPage = vi.fn();
    const { rerender } = render(
      <ScrolledList
        root={null}
        hasNextPage
        isFetchingNextPage={false}
        fetchNextPage={fetchNextPage}
      />,
    );
    expect(observers).toHaveLength(0);
    const root = scroller({ scrollHeight: 900, clientHeight: 600 });
    rerender(
      <ScrolledList
        root={root}
        hasNextPage
        isFetchingNextPage={false}
        fetchNextPage={fetchNextPage}
      />,
    );
    expect(observers).toHaveLength(1);
    expect(observers[0]?.options?.root).toBe(root);
  });

  it('watches the viewport when the given scroller does not scroll, so pages never load back to back', () => {
    const root = scroller({ scrollHeight: 600, clientHeight: 600 });
    render(
      <ScrolledList
        root={root}
        hasNextPage
        isFetchingNextPage={false}
        fetchNextPage={vi.fn()}
      />,
    );
    expect(observers[0]?.options).toEqual({
      root: null,
      rootMargin: LOAD_MORE_ROOT_MARGIN,
    });
  });
});

/** A box with the given scroll and client heights (jsdom lays nothing out). */
function scroller({
  scrollHeight,
  clientHeight,
}: {
  scrollHeight: number;
  clientHeight: number;
}) {
  const element = document.createElement('div');
  Object.defineProperty(element, 'scrollHeight', { value: scrollHeight });
  Object.defineProperty(element, 'clientHeight', { value: clientHeight });
  return element;
}
