/**
 * TaskLink context menu (GH #43): right-click or the ContextMenu key offers
 * Open / Open in new tab / Open in new window.
 */

import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import { getEmojiRegistry } from '@notecove/shared';
import { TaskLink } from '../TaskLink';
import type { TaskCache } from '../../../types/electron';

let mockIsMac = true;
jest.mock('../../../utils/platform', () => ({
  ...jest.requireActual('../../../utils/platform'),
  get IS_MAC() {
    return mockIsMac;
  },
}));

const windowApi = {
  openTaskInNewWindow: jest.fn().mockResolvedValue({ success: true }),
  openTaskInNewTab: jest.fn().mockResolvedValue({ success: true }),
};

const task = {
  id: 'task-1',
  title: 'Fix the bug',
  slug: { short: 'BUG-abc', full: 'BUG-abc:def' },
  stateColor: '#22C55E',
  isTerminal: false,
  childCount: 0,
} as unknown as TaskCache;

beforeAll(() => {
  getEmojiRegistry();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockIsMac = true;
  (window as unknown as { electronAPI: unknown }).electronAPI = { window: windowApi };
});

describe('TaskLink context menu', () => {
  it('offers Open, tab and window; Open runs onClick', () => {
    const onClick = jest.fn();
    render(<TaskLink task={task} onClick={onClick} />);
    fireEvent.contextMenu(screen.getByRole('button'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button')).toBeInTheDocument();
  });

  it('opens the task in a new window / tab', () => {
    render(<TaskLink task={task} onClick={jest.fn()} />);
    fireEvent.contextMenu(screen.getByRole('button'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open in new window' }));
    expect(windowApi.openTaskInNewWindow).toHaveBeenCalledWith('task-1');

    fireEvent.contextMenu(screen.getByRole('button'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open in new tab' }));
    expect(windowApi.openTaskInNewTab).toHaveBeenCalledWith('task-1', true);
  });

  it('omits Open when the link has no click handler', () => {
    const { container } = render(<TaskLink task={task} />);
    fireEvent.contextMenu(container.firstElementChild as Element);
    expect(screen.queryByRole('menuitem', { name: 'Open' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Open in new window' })).toBeInTheDocument();
  });

  it('opens from the keyboard with Shift+F10', () => {
    render(<TaskLink task={task} onClick={jest.fn()} />);
    fireEvent.keyDown(screen.getByRole('button'), { key: 'F10', shiftKey: true });
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });
});
