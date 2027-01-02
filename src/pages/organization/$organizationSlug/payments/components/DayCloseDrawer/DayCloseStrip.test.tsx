import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { StripSub } from './DayCloseStrip.tsx';

const classesOf = (element: HTMLElement) => element.className.split(/\s+/);

describe('StripSub — a strip cell’s sub line', () => {
  it('wraps at every width — no viewport truncation — so a narrow cell never cuts its line', () => {
    render(<StripSub>Accepted by Demo U. · 9:57 pm</StripSub>);
    const sub = classesOf(screen.getByText('Accepted by Demo U. · 9:57 pm'));
    expect(sub).toContain('break-words');
    expect(sub).not.toContain('truncate');
    expect(sub).not.toContain('md:truncate');
  });

  it('keeps its figure in one box that moves whole; only the words around it wrap', () => {
    render(<StripSub figure="₹1,27,122.65">Expected in drawer ₹1,27,122.65</StripSub>);
    const figure = screen.getByText('₹1,27,122.65');
    expect(figure.tagName).toBe('SPAN');
    expect(classesOf(figure)).toEqual(
      expect.arrayContaining(['inline-block', 'max-w-full']),
    );
    const sub = figure.parentElement as HTMLElement;
    expect(sub.textContent).toBe('Expected in drawer ₹1,27,122.65');
    expect(classesOf(sub)).toContain('break-words');
  });

  it('keeps the figure whole wherever the locale puts it', () => {
    render(<StripSub figure="₹300">المبلغ المتوقع ₹300 في الدرج</StripSub>);
    const figure = screen.getByText('₹300');
    expect(classesOf(figure)).toEqual(
      expect.arrayContaining(['inline-block', 'max-w-full']),
    );
    expect(figure.parentElement).toHaveTextContent('المبلغ المتوقع ₹300 في الدرج');
  });

  it('keeps a caller’s classes', () => {
    render(<StripSub className="text-success-strong">Accepted by Nisha S.</StripSub>);
    expect(classesOf(screen.getByText('Accepted by Nisha S.'))).toContain(
      'text-success-strong',
    );
  });

  it.each([
    ['is not in the line', '₹999', 'Expected in drawer ₹300'],
    ['is empty', '', 'Expected in drawer ₹300'],
    ['appears twice', '₹300', '₹300 of ₹300'],
  ])('loses and repeats nothing when the figure %s', (_case, figure, line) => {
    const { container } = render(<StripSub figure={figure}>{line}</StripSub>);
    expect(container.textContent).toBe(line);
    expect(container.querySelectorAll('span span').length).toBeLessThanOrEqual(1);
  });
});
