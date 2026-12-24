/**
 * Tests for taskUnfurlMenuItems — the Unfurl/Collapse and Unfurl all/Collapse all
 * context menu items for task links (GH #57).
 *
 * This builder is a pure function of plain flags/callbacks (mirrors
 * linkOpenMenuItems), so it does not need a real editor instance: the caller
 * (TipTapEditor) is responsible for computing isUnfurled/anyUnfurled from the
 * editor state and wiring onToggle/onToggleAll to the TaskLink plugin commands.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import { Menu } from '@mui/material';
import { taskUnfurlMenuItems } from '../taskUnfurlMenuItems';

function renderItems(props: {
  isUnfurled: boolean;
  anyUnfurled: boolean;
  onToggle: () => void;
  onToggleAll: () => void;
  onDone: () => void;
}): void {
  render(
    <Menu open anchorReference="anchorPosition" anchorPosition={{ top: 0, left: 0 }}>
      {taskUnfurlMenuItems(props)}
    </Menu>
  );
}

describe('taskUnfurlMenuItems', () => {
  it('labels the toggle item "Unfurl" when not unfurled', () => {
    renderItems({
      isUnfurled: false,
      anyUnfurled: false,
      onToggle: jest.fn(),
      onToggleAll: jest.fn(),
      onDone: jest.fn(),
    });
    expect(screen.getByRole('menuitem', { name: 'Unfurl' })).toBeTruthy();
  });

  it('labels the toggle item "Collapse unfurl" when unfurled', () => {
    renderItems({
      isUnfurled: true,
      anyUnfurled: true,
      onToggle: jest.fn(),
      onToggleAll: jest.fn(),
      onDone: jest.fn(),
    });
    expect(screen.getByRole('menuitem', { name: 'Collapse unfurl' })).toBeTruthy();
  });

  it('calls onToggle and onDone when the toggle item is clicked', () => {
    const onToggle = jest.fn();
    const onDone = jest.fn();
    renderItems({
      isUnfurled: false,
      anyUnfurled: false,
      onToggle,
      onToggleAll: jest.fn(),
      onDone,
    });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unfurl' }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('labels the all-links item "Unfurl all task links" when none are unfurled', () => {
    renderItems({
      isUnfurled: false,
      anyUnfurled: false,
      onToggle: jest.fn(),
      onToggleAll: jest.fn(),
      onDone: jest.fn(),
    });
    expect(screen.getByRole('menuitem', { name: 'Unfurl all task links' })).toBeTruthy();
  });

  it('labels the all-links item "Collapse all task links" when any are unfurled', () => {
    renderItems({
      isUnfurled: false,
      anyUnfurled: true,
      onToggle: jest.fn(),
      onToggleAll: jest.fn(),
      onDone: jest.fn(),
    });
    expect(screen.getByRole('menuitem', { name: 'Collapse all task links' })).toBeTruthy();
  });

  it('calls onToggleAll and onDone when the all-links item is clicked', () => {
    const onToggleAll = jest.fn();
    const onDone = jest.fn();
    renderItems({
      isUnfurled: false,
      anyUnfurled: true,
      onToggle: jest.fn(),
      onToggleAll,
      onDone,
    });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Collapse all task links' }));
    expect(onToggleAll).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
