import { fireEvent, render, screen } from '@testing-library/react';
import { axe } from 'vitest-axe';

import { OptimizedImage } from './OptimizedImage.tsx';

describe('OptimizedImage', () => {
  it('renders img with correct alt, width, height', () => {
    render(<OptimizedImage src="/test.png" alt="Test image" width={100} height={50} />);
    const img = screen.getByRole('img', { name: 'Test image' });
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('width', '100');
    expect(img).toHaveAttribute('height', '50');
  });

  it('has lazy loading attribute', () => {
    render(<OptimizedImage src="/test.png" alt="Test" width={50} height={50} />);
    const img = screen.getByRole('img');
    expect(img).toHaveAttribute('loading', 'lazy');
  });

  it('has async decoding', () => {
    render(<OptimizedImage src="/test.png" alt="Test" width={50} height={50} />);
    const img = screen.getByRole('img');
    expect(img).toHaveAttribute('decoding', 'async');
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <OptimizedImage
        src="/test.png"
        alt="Descriptive alt text"
        width={100}
        height={100}
      />,
    );
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it('offers no WebP source for a CDN URL with a query string', () => {
    const { container } = render(
      <OptimizedImage
        src="https://cdn.example.com/p.jpg?sig=a"
        alt="Post"
        width={40}
        height={40}
      />,
    );
    expect(container.querySelector('source')).toBeNull();
  });

  it('shows the fallback after an error, with no source hiding it', () => {
    const { container } = render(
      <OptimizedImage
        src="/photo.png"
        alt="Photo"
        width={40}
        height={40}
        fallback="/blank.png"
      />,
    );
    expect(container.querySelector('source')).not.toBeNull();
    fireEvent.error(screen.getByRole('img'));
    expect(container.querySelector('source')).toBeNull();
    expect(screen.getByRole('img')).toHaveAttribute('src', '/blank.png');
  });
});
