/**
 * LiveAnnouncement tests (WCAG 4.1.3 Status Messages).
 *
 * Screen readers only announce changes to a live region that already exists in the DOM,
 * so the region must stay mounted while its text changes.
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { LiveAnnouncement } from '../LiveAnnouncement';

describe('LiveAnnouncement', () => {
  it('is a polite atomic status region by default', () => {
    render(<LiveAnnouncement message="3 results" data-testid="live" />);
    const region = screen.getByRole('status');
    expect(region).toHaveTextContent('3 results');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toHaveAttribute('aria-atomic', 'true');
  });

  it('uses role=alert and assertive politeness for errors', () => {
    render(<LiveAnnouncement message="Sync failed" severity="error" />);
    const region = screen.getByRole('alert');
    expect(region).toHaveAttribute('aria-live', 'assertive');
  });

  it('stays mounted when the message is cleared', () => {
    const { rerender } = render(<LiveAnnouncement message="3 results" />);
    const region = screen.getByRole('status');
    rerender(<LiveAnnouncement message="" />);
    expect(screen.getByRole('status')).toBe(region);
    expect(region).toBeEmptyDOMElement();
  });

  it('is visually hidden but not display:none', () => {
    render(<LiveAnnouncement message="x" />);
    const style = window.getComputedStyle(screen.getByRole('status'));
    expect(style.display).not.toBe('none');
    expect(style.position).toBe('absolute');
    expect(style.width).toBe('1px');
  });
});
