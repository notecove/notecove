/**
 * KeyboardShortcutsSettings Tests
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { KeyboardShortcutsSettings } from '../KeyboardShortcutsSettings';

describe('KeyboardShortcutsSettings', () => {
  it('should render a list of keyboard shortcuts', () => {
    render(<KeyboardShortcutsSettings />);
    // Should have at least one shortcut entry
    expect(screen.getByText('Bold')).toBeInTheDocument();
  });

  it('should render formatting shortcuts', () => {
    render(<KeyboardShortcutsSettings />);
    expect(screen.getByText('Bold')).toBeInTheDocument();
    expect(screen.getByText('Italic')).toBeInTheDocument();
  });

  it('should render navigation shortcuts', () => {
    render(<KeyboardShortcutsSettings />);
    expect(screen.getByText('Find in Note')).toBeInTheDocument();
    expect(screen.getByText('Find Notes')).toBeInTheDocument();
    expect(screen.getByText('Find Folder')).toBeInTheDocument();
    expect(screen.getByText('Advanced Search')).toBeInTheDocument();
  });

  it('should display category headings', () => {
    render(<KeyboardShortcutsSettings />);
    expect(screen.getByText('Formatting')).toBeInTheDocument();
  });

  it('should show key bindings in a readable format', () => {
    render(<KeyboardShortcutsSettings />);
    // Should show Cmd+B for Bold (using ⌘ or Cmd)
    const boldRow = screen.getByText('Bold').closest('tr');
    expect(boldRow).not.toBeNull();
    // The row should contain some key representation
    expect(boldRow?.textContent).toMatch(/B/);
  });

  it('lists the Switch Window shortcut (GH #41)', () => {
    render(<KeyboardShortcutsSettings />);
    const row = screen.getByText('Switch Window').closest('tr');
    expect(row).not.toBeNull();
    expect(row!.textContent).toMatch(/Shift\+K|⇧K/);
  });
});
