import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';

import { personInitials, shortPersonName } from './person-name.ts';
import { PersonAvatar } from './PersonAvatar.tsx';

describe('personInitials', () => {
  it('takes the first letter of the first two words', () => {
    expect(personInitials('Rhea Shah')).toBe('RS');
    expect(personInitials('  dharti   galani  ')).toBe('DG');
    expect(personInitials('Anaya Mehta Desai')).toBe('AM');
    expect(personInitials('Madonna')).toBe('M');
    expect(personInitials('')).toBe('');
  });
});

describe('shortPersonName', () => {
  it('keeps the first name and the last initial', () => {
    expect(shortPersonName('Riya Shah')).toBe('Riya S.');
    expect(shortPersonName('  Nidhi   Kapoor Mehta ')).toBe('Nidhi K.');
  });

  it('keeps a doctor’s name after the title', () => {
    expect(shortPersonName('Dr. Drashti Desai')).toBe('Dr. Drashti');
    expect(shortPersonName('Dr.Reenal Patel')).toBe('Dr. Reenal');
  });

  it('leaves a single name alone', () => {
    expect(shortPersonName('Madonna')).toBe('Madonna');
    expect(shortPersonName('')).toBe('');
  });
});

describe('PersonAvatar', () => {
  it('draws the initials in the tone, hidden from assistive technology', () => {
    const { container } = render(<PersonAvatar initials="RS" tone="sage" />);
    const root = container.querySelector('[data-slot="person-avatar"]');
    expect(root).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('RS')).toHaveClass(
      'bg-tone-sage',
      'text-tone-sage-foreground',
      'text-micro',
      'font-semibold',
    );
    expect(container.querySelector('[data-slot="avatar"]')).toHaveClass('size-8');
  });

  it('adds the "P" badge for a patient', () => {
    render(<PersonAvatar initials="RS" tone="sage" patient />);
    const badge = screen.getByTestId('patient-badge');
    expect(badge).toHaveTextContent('P');
    expect(badge).toHaveClass('bg-success', 'size-3.5');
  });

  it('adds the violet "L" badge for a lead — the patient’s "P" wins', () => {
    const { rerender } = render(
      <PersonAvatar initials="AP" tone="lav" size="line" lead />,
    );
    const badge = screen.getByTestId('lead-badge');
    expect(badge).toHaveTextContent('L');
    expect(badge).toHaveClass('bg-assist', 'size-2.5');
    rerender(<PersonAvatar initials="AP" tone="lav" size="line" lead patient />);
    expect(screen.queryByTestId('lead-badge')).toBeNull();
    expect(screen.getByTestId('patient-badge')).toHaveTextContent('P');
  });

  it('sizes the card avatar with the 16px badge and a presence dot', () => {
    const { container } = render(
      <PersonAvatar initials="DR" tone="sky" size="card" patient presence="online" />,
    );
    expect(container.querySelector('[data-slot="avatar"]')).toHaveClass('size-12');
    expect(screen.getByTestId('patient-badge')).toHaveClass('size-4');
    expect(container.querySelector('[data-presence="online"]')).toHaveClass(
      'bg-presence-online',
      'size-3',
    );
  });

  it('sizes the chat header avatar at 34px with the 14px badge (H:1830)', () => {
    const { container } = render(
      <PersonAvatar initials="DG" tone="sage" size="header" patient />,
    );
    expect(container.querySelector('[data-slot="avatar"]')).toHaveClass('size-8.5');
    expect(screen.getByTestId('patient-badge')).toHaveClass('size-3.5');
  });

  it('draws the team chip with the 7px presence dot (H:1741)', () => {
    const { container } = render(
      <PersonAvatar initials="RS" tone="blush" size="chip" presence="online" />,
    );
    expect(container.querySelector('[data-slot="avatar"]')).toHaveClass('size-5.5');
    const dot = container.querySelector('[data-presence="online"]');
    expect(dot).toHaveClass('size-1.75', 'border-[1.5px]');
    expect(dot).not.toHaveClass('border-2');
  });

  it('sizes the Leads filter and people-popover avatars at 18, 28 and 30px', () => {
    const sizes = [
      ['line', 'size-4.5'],
      ['list', 'size-7'],
      ['roster', 'size-7.5'],
    ] as const;
    for (const [size, root] of sizes) {
      const { container, unmount } = render(
        <PersonAvatar initials="NK" tone="sage" size={size} />,
      );
      expect(container.querySelector('[data-slot="avatar"]')).toHaveClass(root);
      unmount();
    }
  });

  it('rings a picked person in the tone’s edge colour (never its ink), 2px off the disc', () => {
    const { container } = render(
      <PersonAvatar initials="NK" tone="sage" size="list" selected />,
    );
    const disc = container.querySelector('[data-slot="avatar"]');
    expect(disc).toHaveClass(
      'ring-[1.5px]',
      'ring-offset-2',
      'inset-ring-tone-sage-edge',
      'ring-[color:var(--tw-inset-ring-color)]',
    );
    expect(disc).not.toHaveClass('ring-1', 'ring-tone-sage-foreground');
  });

  it('paints an offline dot in border-strong', () => {
    const { container } = render(
      <PersonAvatar initials="NK" tone="lav" presence="offline" />,
    );
    expect(container.querySelector('[data-presence="offline"]')).toHaveClass(
      'bg-border-strong',
    );
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<PersonAvatar initials="RS" tone="sage" patient />);
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('PersonAvatar — photo, identity / profile sizes, the user’s Status', () => {
  it('draws the photo over the initials, and falls back to them if it fails', async () => {
    const { container } = render(
      <PersonAvatar
        initials="AL"
        tone="stone"
        size="profile"
        src="https://signed.test/a.png"
      />,
    );
    const photo = screen.getByTestId('person-avatar-photo');
    expect(photo).toHaveAttribute('src', 'https://signed.test/a.png');
    // Decorative like the disc: the caller names the picture beside it.
    expect(photo).toHaveAttribute('alt', '');
    expect(container.querySelector('[data-slot="avatar"]')).toHaveClass('size-16');
    expect(await axe(container)).toHaveNoViolations();

    fireEvent.error(photo);
    expect(screen.queryByTestId('person-avatar-photo')).not.toBeInTheDocument();
    expect(container).toHaveTextContent('AL');
  });

  // The link is signed for minutes: one that ran out leaves the letters, and the next read's
  // fresh link shows the photo again.
  it('shows the photo again once its expired link is replaced by a fresh one', () => {
    const avatarWith = (src: string | null) => (
      <PersonAvatar initials="AL" tone="stone" src={src} />
    );
    const { rerender } = render(avatarWith('https://signed.test/a.png?sig=one'));
    fireEvent.error(screen.getByTestId('person-avatar-photo'));
    rerender(avatarWith('https://signed.test/a.png?sig=one'));
    expect(screen.queryByTestId('person-avatar-photo')).not.toBeInTheDocument();
    rerender(avatarWith('https://signed.test/a.png?sig=two'));
    expect(screen.getByTestId('person-avatar-photo')).toHaveAttribute(
      'src',
      'https://signed.test/a.png?sig=two',
    );
    rerender(avatarWith(null));
    expect(screen.queryByTestId('person-avatar-photo')).not.toBeInTheDocument();
  });

  it.each([
    ['online', 'bg-presence-online'],
    ['away', 'bg-tone-butter-dot'],
    ['busy', 'bg-now-indicator'],
    ['offline', 'bg-border-strong'],
  ] as const)('paints the %s dot', (presence, fill) => {
    const { container } = render(
      <PersonAvatar initials="RV" tone="sky" size="identity" presence={presence} />,
    );
    expect(container.querySelector(`[data-presence="${presence}"]`)).toHaveClass(fill);
    expect(container.querySelector('[data-slot="avatar"]')).toHaveClass('size-10');
  });

  it('keeps a loaded photo under its link when the same file is signed again', () => {
    const file = 'https://files.clinozy.test/avatars/usr_a/one.png';
    const { rerender } = render(
      <PersonAvatar initials="RS" tone="sage" src={`${file}?signature=first`} />,
    );
    const photo = () => screen.getByTestId('person-avatar-photo');
    // Not loaded yet: the newest link is the one to try.
    rerender(<PersonAvatar initials="RS" tone="sage" src={`${file}?signature=second`} />);
    expect(photo()).toHaveAttribute('src', `${file}?signature=second`);
    fireEvent.load(photo());
    rerender(<PersonAvatar initials="RS" tone="sage" src={`${file}?signature=third`} />);
    expect(photo()).toHaveAttribute('src', `${file}?signature=second`);
    // Another file is another photo; none is the letters.
    rerender(
      <PersonAvatar initials="RS" tone="sage" src="https://files.clinozy.test/b.png" />,
    );
    expect(photo()).toHaveAttribute('src', 'https://files.clinozy.test/b.png');
    rerender(<PersonAvatar initials="RS" tone="sage" src={null} />);
    expect(screen.queryByTestId('person-avatar-photo')).not.toBeInTheDocument();
  });

  it('draws another person’s photo in an element of its own, so no face stays under a new name', () => {
    const { rerender } = render(
      <PersonAvatar initials="RS" tone="sage" src="https://files.clinozy.test/a.png" />,
    );
    const first = screen.getByTestId('person-avatar-photo');
    fireEvent.load(first);
    rerender(
      <PersonAvatar initials="TB" tone="sage" src="https://files.clinozy.test/b.png" />,
    );
    expect(first).not.toBeInTheDocument();
    expect(screen.getByTestId('person-avatar-photo')).not.toBe(first);
  });

  it('gives up a kept link that has run out for the one signed last', () => {
    const file = 'https://files.clinozy.test/a.png';
    const avatarWith = (src: string | null) => (
      <PersonAvatar initials="RS" tone="sage" src={src} />
    );
    const { rerender } = render(avatarWith(`${file}?signature=first`));
    const photo = () => screen.getByTestId('person-avatar-photo');
    fireEvent.load(photo());
    rerender(avatarWith(null));
    rerender(avatarWith(`${file}?signature=later`));
    expect(photo()).toHaveAttribute('src', `${file}?signature=first`);
    fireEvent.error(photo());
    expect(photo()).toHaveAttribute('src', `${file}?signature=later`);
  });
});
