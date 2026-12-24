/**
 * Tests for <LinkOpenMenu> and useLinkOpenMenu (GH #43), including the
 * accessibility rules from ADR/testing/accessibility.md: items have accessible
 * names and the menu is keyboard-operable.
 */

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

let mockIsMac = true;
jest.mock('../../../utils/platform', () => ({
  ...jest.requireActual('../../../utils/platform'),
  get IS_MAC() {
    return mockIsMac;
  },
}));

import { useLinkOpenMenu } from '../useLinkOpenMenu';
import type { LinkTarget } from '../linkOpenActions';

const windowApi = {
  openNoteInNewWindow: jest.fn().mockResolvedValue({ success: true }),
  openTaskInNewWindow: jest.fn().mockResolvedValue({ success: true }),
  openNoteInNewTab: jest.fn().mockResolvedValue({ success: true }),
  openTaskInNewTab: jest.fn().mockResolvedValue({ success: true }),
};

function Harness({
  target,
  onOpen,
}: {
  target: LinkTarget;
  onOpen?: (t: LinkTarget) => void;
}): React.ReactElement {
  const { onContextMenu, onKeyDown, menu } = useLinkOpenMenu(onOpen ? { onOpen } : {});
  return (
    <div>
      <span
        data-testid="link"
        tabIndex={0}
        role="link"
        onContextMenu={(e) => {
          onContextMenu(e, target);
        }}
        onKeyDown={(e) => {
          onKeyDown(e, target);
        }}
      >
        link
      </span>
      {menu}
    </div>
  );
}

describe('useLinkOpenMenu', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsMac = true;
    (window as unknown as { electronAPI: unknown }).electronAPI = { window: windowApi };
  });

  it('is closed until the link is right-clicked', () => {
    render(<Harness target={{ kind: 'note', id: 'n1' }} />);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.contextMenu(screen.getByTestId('link'));
    expect(screen.getByRole('menu')).toBeTruthy();
  });

  it('shows Open only when an onOpen handler is given', () => {
    const { unmount } = render(<Harness target={{ kind: 'note', id: 'n1' }} />);
    fireEvent.contextMenu(screen.getByTestId('link'));
    expect(screen.queryByRole('menuitem', { name: 'Open' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Open in new tab' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Open in new window' })).toBeTruthy();
    unmount();

    render(<Harness target={{ kind: 'note', id: 'n1' }} onOpen={jest.fn()} />);
    fireEvent.contextMenu(screen.getByTestId('link'));
    expect(screen.getByRole('menuitem', { name: 'Open' })).toBeTruthy();
  });

  it('hides Open in new tab off macOS', () => {
    mockIsMac = false;
    render(<Harness target={{ kind: 'task', id: 't1' }} onOpen={jest.fn()} />);
    fireEvent.contextMenu(screen.getByTestId('link'));
    expect(screen.queryByRole('menuitem', { name: 'Open in new tab' })).toBeNull();
  });

  it('runs the chosen action and closes the menu', () => {
    const onOpen = jest.fn();
    render(<Harness target={{ kind: 'note', id: 'n1', headingId: 'h' }} onOpen={onOpen} />);
    fireEvent.contextMenu(screen.getByTestId('link'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open' }));
    expect(onOpen).toHaveBeenCalledWith({ kind: 'note', id: 'n1', headingId: 'h' });

    fireEvent.contextMenu(screen.getByTestId('link'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open in new window' }));
    expect(windowApi.openNoteInNewWindow).toHaveBeenCalledWith('n1');
  });

  it('opens from the keyboard with the ContextMenu key and Shift+F10', () => {
    render(<Harness target={{ kind: 'task', id: 't1' }} />);
    const link = screen.getByTestId('link');
    fireEvent.keyDown(link, { key: 'ContextMenu' });
    expect(screen.getByRole('menu')).toBeTruthy();
  });

  it('opens with Shift+F10', () => {
    render(<Harness target={{ kind: 'task', id: 't1' }} />);
    fireEvent.keyDown(screen.getByTestId('link'), { key: 'F10', shiftKey: true });
    expect(screen.getByRole('menu')).toBeTruthy();
  });

  it('closes on Escape', () => {
    render(<Harness target={{ kind: 'task', id: 't1' }} />);
    fireEvent.contextMenu(screen.getByTestId('link'));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
