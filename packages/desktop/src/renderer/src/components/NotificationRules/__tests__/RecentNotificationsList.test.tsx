import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { RecentNotificationsList } from '../RecentNotificationsList';
import type { RecentNotificationMatchDto } from '../../../../../main/ipc/handlers/notification-match-handlers';

function makeMatch(
  overrides: Partial<RecentNotificationMatchDto> = {}
): RecentNotificationMatchDto {
  return {
    ruleId: 'rule-1',
    ruleName: 'Done Alert',
    projectId: 'proj-1',
    taskId: 'task-1',
    matchedAt: 1700000000000,
    task: {
      id: 'task-1',
      title: 'Ship the thing',
    } as RecentNotificationMatchDto['task'],
    ...overrides,
  };
}

let listRecent: jest.Mock;
let openWindowWithTask: jest.Mock;

beforeEach(() => {
  listRecent = jest.fn().mockResolvedValue([]);
  openWindowWithTask = jest.fn().mockResolvedValue(undefined);

  Object.defineProperty(window, 'electronAPI', {
    value: {
      notificationMatch: { listRecent },
      project: { openWindowWithTask },
    },
    writable: true,
    configurable: true,
  });
});

describe('RecentNotificationsList', () => {
  it('renders recent matches from the buffer in order', async () => {
    listRecent.mockResolvedValue([
      makeMatch({ ruleId: 'rule-1', ruleName: 'Done Alert', taskId: 'task-1' }),
      makeMatch({
        ruleId: 'rule-2',
        ruleName: 'Blocked Alert',
        taskId: 'task-2',
        task: { id: 'task-2', title: 'Fix the bug' } as RecentNotificationMatchDto['task'],
      }),
    ]);

    render(<RecentNotificationsList />);

    const rows = await screen.findAllByRole('button');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Done Alert');
    expect(rows[0]).toHaveTextContent('Ship the thing');
    expect(rows[1]).toHaveTextContent('Blocked Alert');
    expect(rows[1]).toHaveTextContent('Fix the bug');
  });

  it('shows an empty state when there are no recent matches', async () => {
    listRecent.mockResolvedValue([]);

    render(<RecentNotificationsList />);

    expect(await screen.findByText(/no recent notifications/i)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('falls back to a placeholder when the matched task no longer exists', async () => {
    listRecent.mockResolvedValue([makeMatch({ task: null })]);

    render(<RecentNotificationsList />);

    const row = await screen.findByRole('button');
    expect(row).toHaveTextContent(/task no longer exists/i);
  });

  it('opens the matched task when a row is clicked', async () => {
    listRecent.mockResolvedValue([makeMatch({ projectId: 'proj-1', taskId: 'task-1' })]);

    render(<RecentNotificationsList />);

    const row = await screen.findByRole('button');
    fireEvent.click(row);

    await waitFor(() => expect(openWindowWithTask).toHaveBeenCalledWith('proj-1', 'task-1'));
  });

  it('does not open a task when the matched task no longer exists', async () => {
    listRecent.mockResolvedValue([makeMatch({ task: null })]);

    render(<RecentNotificationsList />);

    const row = await screen.findByRole('button');
    fireEvent.click(row);

    expect(openWindowWithTask).not.toHaveBeenCalled();
  });
});
