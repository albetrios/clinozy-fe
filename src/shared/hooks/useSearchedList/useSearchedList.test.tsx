import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  Command,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/shared/components/ui/command.tsx';

import { type SearchAnswer, searchAnswerOf, useSearchedList } from './useSearchedList.ts';

const onPick = vi.fn<(value: string) => void>();

interface ListProps {
  text: string;
  answer: SearchAnswer;
  people: readonly string[];
  /** Rows that are no answer of the search, before the people (⌘K's commands). */
  commands?: readonly string[];
}

/** A searched cmdk list, its text, answer and rows set by the test. */
function List({ text, answer, people, commands = [] }: ListProps) {
  const rows = [...commands, ...people];
  const list = useSearchedList({
    text,
    answer,
    rows,
    firstAnswer: people[0],
    isLocal: (value) => value.startsWith('command:'),
    onAnswer: onPick,
  });
  return (
    <Command
      shouldFilter={false}
      loop
      value={list.highlighted}
      onValueChange={list.onValueChange}
      onKeyDown={list.onKeyDown}
      {...list.boxProps}
    >
      <CommandInput value={text} onValueChange={() => {}} />
      <output>{list.picksAtOnce ? 'picks' : 'waits'}</output>
      <CommandList>
        {rows.map((value) => (
          <CommandItem key={value} value={value} onSelect={() => onPick(value)}>
            {value}
          </CommandItem>
        ))}
      </CommandList>
    </Command>
  );
}

const box = () => screen.getByRole('combobox');
/** Presses a key, then lets the event's microtasks run. */
async function press(key: string, init: Partial<KeyboardEventInit> = {}) {
  await act(async () => {
    fireEvent.keyDown(box(), { key, ...init });
  });
}
const highlighted = () =>
  screen
    .getAllByRole('option')
    .find((row) => row.getAttribute('aria-selected') === 'true')?.textContent;

/** The rows of "meena" on screen while "meenakshi" waits. */
const WAITING: ListProps = {
  text: 'meenakshi',
  answer: 'waiting',
  people: ['Meena', 'Meenal'],
};
const ANSWERED: ListProps = { ...WAITING, answer: 'answered', people: ['Meenakshi'] };

let rerender: (props: ListProps) => void;
function show(props: ListProps) {
  const view = render(<List {...props} />);
  rerender = (next) => view.rerender(<List {...next} />);
  return view;
}

beforeEach(() => {
  onPick.mockReset();
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('useSearchedList — ↵ while the answer waits', () => {
  it('keeps the press and picks the first person of the answer, once', async () => {
    show(WAITING);
    await press('Enter');
    await press('Enter');
    expect(onPick).not.toHaveBeenCalled();
    rerender(ANSWERED);
    expect(onPick).toHaveBeenCalledExactlyOnceWith('Meenakshi');
    rerender({ ...ANSWERED, people: ['Meenakshi', 'Somebody'] });
    expect(onPick).toHaveBeenCalledTimes(1);
  });

  it('ignores the late second press of two, and takes one again after a moment', async () => {
    show(WAITING);
    await press('Enter');
    rerender(ANSWERED);
    await press('Enter');
    expect(onPick).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(500);
    await press('Enter');
    expect(onPick).toHaveBeenCalledTimes(2);
  });

  it('does not count rows of another earlier search as the answer', async () => {
    show(WAITING);
    await press('Enter');
    rerender({ ...WAITING, people: ['Meenaz'] });
    expect(onPick).not.toHaveBeenCalled();
    rerender(ANSWERED);
    expect(onPick).toHaveBeenCalledExactlyOnceWith('Meenakshi');
  });

  it('picks nobody for an empty answer, and never later', async () => {
    show(WAITING);
    await press('Enter');
    rerender({ ...ANSWERED, people: [] });
    rerender(ANSWERED);
    expect(onPick).not.toHaveBeenCalled();
  });

  it.each(['failed', 'idle'] as const)(
    'drops the press when it is %s',
    async (answer) => {
      show(WAITING);
      await press('Enter');
      rerender({ ...WAITING, answer });
      rerender(ANSWERED);
      expect(onPick).not.toHaveBeenCalled();
    },
  );

  it('drops the press when the text changes, even back again', async () => {
    show(WAITING);
    await press('Enter');
    rerender({ ...WAITING, text: 'meenaksh' });
    rerender(WAITING);
    rerender(ANSWERED);
    expect(onPick).not.toHaveBeenCalled();
  });

  it.each([
    'ArrowDown',
    'ArrowUp',
    'Home',
    'End',
    'PageDown',
    'PageUp',
    'Escape',
    'Tab',
    'x',
  ])('drops the press on %s', async (key) => {
    show(WAITING);
    await press('Enter');
    await press(key);
    rerender(ANSWERED);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('drops the press on a pointer press, a click and focus leaving', async () => {
    const leave = [
      () => fireEvent.pointerDown(screen.getByRole('listbox')),
      () => fireEvent.click(screen.getByRole('listbox')),
      () => fireEvent.blur(box()),
    ];
    for (const act of leave) {
      const { unmount } = show(WAITING);
      await press('Enter');
      act();
      rerender(ANSWERED);
      expect(onPick).not.toHaveBeenCalled();
      unmount();
    }
  });

  it('takes no ↵ of an IME composition for a press', async () => {
    show(WAITING);
    await press('Enter', { isComposing: true });
    // Safari: the composition ends first, then its ↵ comes as a key of its own.
    fireEvent.compositionEnd(box());
    await press('Enter', { keyCode: 229 });
    rerender(ANSWERED);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('takes the ↵ pressed after an IME composition is done', async () => {
    show(WAITING);
    fireEvent.compositionEnd(box());
    vi.advanceTimersByTime(100);
    await press('Enter');
    rerender(ANSWERED);
    expect(onPick).toHaveBeenCalledTimes(1);
  });

  it('takes ↵ held down for one press', async () => {
    show(WAITING);
    await press('Enter');
    await press('Enter', { repeat: true });
    rerender(ANSWERED);
    vi.advanceTimersByTime(500);
    await press('Enter', { repeat: true });
    expect(onPick).toHaveBeenCalledTimes(1);
  });

  it('keeps nothing before anything is typed', async () => {
    show({ text: '', answer: 'waiting', people: ['Meena'] });
    await press('Enter');
    rerender({ text: '', answer: 'answered', people: ['Meena'] });
    expect(onPick).not.toHaveBeenCalled();
  });

  it('runs a local row at once, and keeps the press on a person', async () => {
    show({ ...WAITING, commands: ['command:new'] });
    await press('Enter');
    expect(onPick).toHaveBeenCalledExactlyOnceWith('command:new');
  });

  it('picks an old row on a click', () => {
    show(WAITING);
    fireEvent.click(screen.getByText('Meenal'));
    expect(onPick).toHaveBeenCalledExactlyOnceWith('Meenal');
  });
});

describe('useSearchedList — the highlight', () => {
  it('picks the row the keys moved to, though it is an old one', async () => {
    show(WAITING);
    expect(screen.getByRole('status')).toHaveTextContent('waits');
    await press('ArrowDown');
    expect(highlighted()).toBe('Meenal');
    expect(screen.getByRole('status')).toHaveTextContent('picks');
    await press('Enter');
    expect(onPick).toHaveBeenCalledExactlyOnceWith('Meenal');
  });

  it('does not take a hovered row for a choice', async () => {
    show(WAITING);
    await act(async () => {
      fireEvent.pointerMove(screen.getByText('Meenal'));
    });
    expect(highlighted()).toBe('Meenal');
    await press('Enter');
    expect(onPick).not.toHaveBeenCalled();
    rerender(ANSWERED);
    expect(onPick).toHaveBeenCalledExactlyOnceWith('Meenakshi');
  });

  it('stays on the same person as rows change around them', async () => {
    show(WAITING);
    await press('ArrowDown');
    rerender({ ...ANSWERED, people: ['Meenakshi', 'Meenaz', 'Meenal'] });
    expect(highlighted()).toBe('Meenal');
    await press('Enter');
    expect(onPick).toHaveBeenCalledExactlyOnceWith('Meenal');
  });

  it('does not pick who slid in when the chosen person goes, until a moment passed', async () => {
    show(WAITING);
    await press('ArrowDown');
    rerender(ANSWERED);
    expect(highlighted()).toBe('Meenakshi');
    await press('Enter');
    expect(onPick).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    await press('Enter');
    expect(onPick).toHaveBeenCalledExactlyOnceWith('Meenakshi');
  });

  it('waits for the answer when the chosen person goes before it is in', async () => {
    show(WAITING);
    await press('ArrowDown');
    rerender({ ...WAITING, people: ['Meenaz'] });
    vi.advanceTimersByTime(500);
    await press('Enter');
    expect(onPick).not.toHaveBeenCalled();
    rerender(ANSWERED);
    expect(onPick).toHaveBeenCalledExactlyOnceWith('Meenakshi');
  });

  it('↵ while the list is away is for the person moved to — or nobody', async () => {
    const { unmount } = show(WAITING);
    await press('ArrowDown');
    rerender({ ...WAITING, people: [] });
    await press('Enter');
    rerender({ ...ANSWERED, people: ['Meenakshi', 'Meenal'] });
    expect(onPick).toHaveBeenCalledExactlyOnceWith('Meenal');
    unmount();

    onPick.mockReset();
    show(WAITING);
    await press('ArrowDown');
    rerender({ ...WAITING, people: [] });
    await press('Enter');
    rerender(ANSWERED);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('starts on the first row again once the text changes', async () => {
    show(WAITING);
    await press('ArrowDown');
    rerender({ ...WAITING, text: 'meenaks' });
    expect(highlighted()).toBe('Meena');
  });
});

describe('searchAnswerOf', () => {
  const query = { hasData: true, isPlaceholderData: false, isError: false };
  it.each([
    ['nothing is asked', { live: false, caughtUp: true, query }, 'idle'],
    ['the debounce runs', { live: true, caughtUp: false, query }, 'waiting'],
    [
      'the rows are the last search’s',
      { live: true, caughtUp: true, query: { ...query, isPlaceholderData: true } },
      'waiting',
    ],
    [
      'the first read runs',
      { live: true, caughtUp: true, query: { ...query, hasData: false } },
      'waiting',
    ],
    ['the answer is in', { live: true, caughtUp: true, query }, 'answered'],
    [
      'a later read of it failed',
      { live: true, caughtUp: true, query: { ...query, isError: true } },
      'answered',
    ],
    [
      'the rows are kept from before this list asked, and asking again failed',
      {
        live: true,
        caughtUp: true,
        query: { ...query, isError: true, isKeptFromBefore: true },
      },
      'failed',
    ],
    [
      'it failed',
      { live: true, caughtUp: true, query: { ...query, hasData: false, isError: true } },
      'failed',
    ],
  ] as const)('%s', (_when, input, answer) => {
    expect(searchAnswerOf(input)).toBe(answer);
  });
});
