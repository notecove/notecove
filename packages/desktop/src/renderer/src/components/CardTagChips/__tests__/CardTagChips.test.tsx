/**
 * CardTagChips Component Tests
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CardTagChips } from '../CardTagChips';

describe('CardTagChips', () => {
  it('renders nothing when tags array is empty', () => {
    const { container } = render(<CardTagChips tags={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when tags is undefined', () => {
    const { container } = render(<CardTagChips />);
    expect(container.firstChild).toBeNull();
  });

  it('renders all tags when 3 or fewer', () => {
    const tags = [
      { id: '1', name: 'work' },
      { id: '2', name: 'urgent' },
      { id: '3', name: 'bug' },
    ];
    render(<CardTagChips tags={tags} />);

    expect(screen.getByText('#work')).toBeInTheDocument();
    expect(screen.getByText('#urgent')).toBeInTheDocument();
    expect(screen.getByText('#bug')).toBeInTheDocument();
    expect(screen.queryByText(/\+\d+ more/)).not.toBeInTheDocument();
  });

  it('truncates at 3 tags and shows overflow count', () => {
    const tags = [
      { id: '1', name: 'work' },
      { id: '2', name: 'urgent' },
      { id: '3', name: 'bug' },
      { id: '4', name: 'feature' },
      { id: '5', name: 'docs' },
    ];
    render(<CardTagChips tags={tags} />);

    expect(screen.getByText('#work')).toBeInTheDocument();
    expect(screen.getByText('#urgent')).toBeInTheDocument();
    expect(screen.getByText('#bug')).toBeInTheDocument();
    expect(screen.queryByText('#feature')).not.toBeInTheDocument();
    expect(screen.queryByText('#docs')).not.toBeInTheDocument();
    expect(screen.getByText('+2 more')).toBeInTheDocument();
  });

  it('renders a single tag correctly', () => {
    const tags = [{ id: '1', name: 'solo' }];
    render(<CardTagChips tags={tags} />);

    expect(screen.getByText('#solo')).toBeInTheDocument();
  });

  it('uses small chip styling with data-testid', () => {
    const tags = [{ id: '1', name: 'test' }];
    render(<CardTagChips tags={tags} />);

    expect(screen.getByTestId('card-tag-chips')).toBeInTheDocument();
  });
});
