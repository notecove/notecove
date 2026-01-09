/**
 * PriorityIndicator Component Tests
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { PriorityIndicator } from '../PriorityIndicator';

describe('PriorityIndicator', () => {
  it('renders 5 bars', () => {
    render(<PriorityIndicator priority={3} />);

    // Get the container with role="img"
    const container = screen.getByRole('img', { name: /Priority 3 of 5/ });
    expect(container).toBeInTheDocument();

    // Should have 5 child divs (bars)
    expect(container.children.length).toBe(5);
  });

  it('has correct aria-label for accessibility', () => {
    render(<PriorityIndicator priority={4} />);

    expect(screen.getByRole('img', { name: 'Priority 4 of 5' })).toBeInTheDocument();
  });

  it('renders priority 1 correctly', () => {
    render(<PriorityIndicator priority={1} />);
    expect(screen.getByRole('img', { name: 'Priority 1 of 5' })).toBeInTheDocument();
  });

  it('renders priority 5 correctly', () => {
    render(<PriorityIndicator priority={5} />);
    expect(screen.getByRole('img', { name: 'Priority 5 of 5' })).toBeInTheDocument();
  });

  it('accepts small size prop', () => {
    render(<PriorityIndicator priority={3} size="small" />);
    expect(screen.getByRole('img', { name: 'Priority 3 of 5' })).toBeInTheDocument();
  });

  it('accepts medium size prop', () => {
    render(<PriorityIndicator priority={3} size="medium" />);
    expect(screen.getByRole('img', { name: 'Priority 3 of 5' })).toBeInTheDocument();
  });
});
