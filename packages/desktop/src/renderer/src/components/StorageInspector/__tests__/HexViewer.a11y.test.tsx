/**
 * HexViewer keyboard accessibility (WCAG 2.1.1, 4.1.2): byte selection used to be mouse-only.
 * The hex bytes are a grid with a roving tab stop and arrow-key navigation.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { HexViewer } from '../HexViewer';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

const data = Uint8Array.from({ length: 40 }, (_, i) => i);

const cell = (offset: number): HTMLElement =>
  screen.getByRole('gridcell', { name: new RegExp(`offset ${offset} `) });

describe('HexViewer keyboard accessibility', () => {
  it('is a labelled grid with a single tab stop', () => {
    render(<HexViewer data={data} onHighlightChange={jest.fn()} />);
    expect(screen.getByRole('grid', { name: 'Hex dump' })).toBeInTheDocument();
    const stops = screen.getAllByRole('gridcell').filter((c) => c.getAttribute('tabindex') === '0');
    expect(stops).toHaveLength(1);
    expect(cell(0)).toHaveAttribute('tabindex', '0');
  });

  it('moves focus with the arrow, Home, End keys', () => {
    render(<HexViewer data={data} onHighlightChange={jest.fn()} />);
    cell(0).focus();
    fireEvent.keyDown(cell(0), { key: 'ArrowRight' });
    expect(cell(1)).toHaveFocus();
    expect(cell(1)).toHaveAttribute('tabindex', '0');
    expect(cell(0)).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(cell(1), { key: 'ArrowDown' });
    expect(cell(17)).toHaveFocus();
    fireEvent.keyDown(cell(17), { key: 'ArrowLeft' });
    expect(cell(16)).toHaveFocus();
    fireEvent.keyDown(cell(16), { key: 'End' });
    expect(cell(31)).toHaveFocus();
    fireEvent.keyDown(cell(31), { key: 'Home' });
    expect(cell(16)).toHaveFocus();
    fireEvent.keyDown(cell(16), { key: 'ArrowUp' });
    expect(cell(0)).toHaveFocus();
  });

  it('does not move past the first or last byte', () => {
    render(<HexViewer data={data} onHighlightChange={jest.fn()} />);
    cell(0).focus();
    fireEvent.keyDown(cell(0), { key: 'ArrowLeft' });
    expect(cell(0)).toHaveFocus();
    fireEvent.keyDown(cell(0), { key: 'ArrowDown' });
    fireEvent.keyDown(cell(16), { key: 'ArrowDown' });
    expect(cell(32)).toHaveFocus();
    fireEvent.keyDown(cell(32), { key: 'ArrowDown' });
    expect(cell(32)).toHaveFocus();
  });

  it.each(['Enter', ' '])('selects the focused byte with the %j key', (key) => {
    const onHighlightChange = jest.fn();
    render(<HexViewer data={data} onHighlightChange={onHighlightChange} />);
    fireEvent.keyDown(cell(5), { key });
    expect(onHighlightChange).toHaveBeenCalledWith({ start: 5, end: 6 });
  });

  it('marks highlighted bytes as selected', () => {
    render(<HexViewer data={data} highlightRange={{ start: 2, end: 4 }} />);
    expect(cell(2)).toHaveAttribute('aria-selected', 'true');
    expect(cell(4)).toHaveAttribute('aria-selected', 'false');
  });

  it('has no axe violations', async () => {
    const { container } = render(<HexViewer data={data} onHighlightChange={jest.fn()} />);
    await expectNoA11yViolations(container);
  });
});
