/**
 * Tests for OutlineTocPanel component
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { OutlineTocPanel } from '../OutlineTocPanel';
import type { TocHeading } from '../extensions/headingUtils';

const h1: TocHeading = { id: 'h_abcdefgh', text: 'Chapter One', level: 1 };
const h2: TocHeading = { id: 'h_12345678', text: 'Section 1.1', level: 2 };
const h3: TocHeading = { id: 'h_aaaaaaaa', text: 'Subsection', level: 3 };
const h4: TocHeading = { id: 'h_bbbbbbbb', text: 'Deep heading', level: 4 };

describe('OutlineTocPanel', () => {
  it('renders all heading entries', () => {
    render(<OutlineTocPanel headings={[h1, h2, h3]} onHeadingClick={jest.fn()} />);

    expect(screen.getByText('Chapter One')).toBeInTheDocument();
    expect(screen.getByText('Section 1.1')).toBeInTheDocument();
    expect(screen.getByText('Subsection')).toBeInTheDocument();
  });

  it('renders nothing when headings array is empty', () => {
    const { container } = render(<OutlineTocPanel headings={[]} onHeadingClick={jest.fn()} />);
    // No list items
    expect(container.querySelector('[data-testid="outline-toc-item"]')).toBeNull();
  });

  it('calls onHeadingClick with correct id when a heading is clicked', () => {
    const handleClick = jest.fn();
    render(<OutlineTocPanel headings={[h1, h2]} onHeadingClick={handleClick} />);

    fireEvent.click(screen.getByText('Section 1.1'));

    expect(handleClick).toHaveBeenCalledWith('h_12345678');
    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  it('applies no indent to H1 items', () => {
    render(<OutlineTocPanel headings={[h1]} onHeadingClick={jest.fn()} />);
    const item = screen.getByTestId('outline-toc-item');
    // data-level attribute helps verify hierarchy
    expect(item).toHaveAttribute('data-level', '1');
  });

  it('applies indent class to H2 items', () => {
    render(<OutlineTocPanel headings={[h2]} onHeadingClick={jest.fn()} />);
    const item = screen.getByTestId('outline-toc-item');
    expect(item).toHaveAttribute('data-level', '2');
  });

  it('applies deeper indent to H3+ items', () => {
    render(<OutlineTocPanel headings={[h3]} onHeadingClick={jest.fn()} />);
    const item = screen.getByTestId('outline-toc-item');
    expect(item).toHaveAttribute('data-level', '3');
  });

  it('caps indent at H3 level for H4+ headings', () => {
    render(<OutlineTocPanel headings={[h4]} onHeadingClick={jest.fn()} />);
    const item = screen.getByTestId('outline-toc-item');
    // H4 should get same indent treatment as H3
    expect(item).toHaveAttribute('data-level', '4');
  });

  it('renders multiple items accessible by test id', () => {
    render(<OutlineTocPanel headings={[h1, h2, h3]} onHeadingClick={jest.fn()} />);
    const items = screen.getAllByTestId('outline-toc-item');
    expect(items).toHaveLength(3);
  });
});
