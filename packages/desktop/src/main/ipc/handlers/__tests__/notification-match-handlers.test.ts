/**
 * Notification Match IPC Handler Tests
 *
 * Read-only access to the shared NotificationPipeline's in-memory recent-matches buffer,
 * consumed by the Settings UI's Recent Notifications view. See gh#124.
 */
import type { HandlerContext } from '../types';
import type { RecentNotificationMatch } from '../../../services/match-coalescing-buffer';

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
}));

jest.mock('../../../services/notification-pipeline', () => ({
  getRecentNotificationMatches: jest.fn(),
}));

import { ipcMain } from 'electron';
import { getRecentNotificationMatches } from '../../../services/notification-pipeline';
import {
  registerNotificationMatchHandlers,
  unregisterNotificationMatchHandlers,
} from '../notification-match-handlers';

const mockIpcMain = ipcMain as jest.Mocked<typeof ipcMain>;
const mockGetRecentNotificationMatches = getRecentNotificationMatches as jest.Mock;

function createMockMatch(
  overrides: Partial<RecentNotificationMatch> = {}
): RecentNotificationMatch {
  return {
    rule: {
      id: 'rule-1',
      projectId: 'proj-1',
      name: 'Done Alert',
      fromFilterJson: null,
      toFilterJson: null,
      notifyOnCatchup: false,
      enabled: true,
      createdAt: 1000,
      updatedAt: 1000,
    },
    taskId: 'task-1',
    beforeTask: null,
    afterTask: { stateId: 'done', typeId: 'task' } as RecentNotificationMatch['afterTask'],
    origin: 'cli',
    matchedAt: 1700000000000,
    ...overrides,
  } as RecentNotificationMatch;
}

describe('Notification Match Handlers', () => {
  let mockTaskRepo: { getTask: jest.Mock };
  let mockDatabase: { getTaskRepository: jest.Mock };
  let mockContext: HandlerContext;

  beforeEach(() => {
    jest.clearAllMocks();
    mockTaskRepo = {
      getTask: jest.fn(),
    };
    mockDatabase = {
      getTaskRepository: jest.fn().mockReturnValue(mockTaskRepo),
    };
    mockContext = {
      database: mockDatabase,
    } as unknown as HandlerContext;
  });

  function getHandler(channel: string) {
    registerNotificationMatchHandlers(mockContext);
    const calls = (mockIpcMain.handle as jest.Mock).mock.calls as [
      string,
      (...args: unknown[]) => unknown,
    ][];
    const call = calls.find(([c]) => c === channel);
    if (!call) throw new Error(`Handler not registered: ${channel}`);
    return call[1];
  }

  it('registers the listRecent channel', () => {
    registerNotificationMatchHandlers(mockContext);
    expect(mockIpcMain.handle).toHaveBeenCalledWith(
      'notification-match:listRecent',
      expect.any(Function)
    );
  });

  it('unregisters the listRecent channel', () => {
    unregisterNotificationMatchHandlers();
    expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('notification-match:listRecent');
  });

  describe('notification-match:listRecent', () => {
    it('resolves each match to a DTO with its task', async () => {
      const match = createMockMatch();
      mockGetRecentNotificationMatches.mockReturnValue([match]);
      const task = { id: 'task-1', title: 'Ship the thing' };
      mockTaskRepo.getTask.mockResolvedValue(task);

      const handler = getHandler('notification-match:listRecent');
      const result = await handler(null);

      expect(mockTaskRepo.getTask).toHaveBeenCalledWith('task-1');
      expect(result).toEqual([
        {
          ruleId: 'rule-1',
          ruleName: 'Done Alert',
          projectId: 'proj-1',
          taskId: 'task-1',
          matchedAt: 1700000000000,
          task,
        },
      ]);
    });

    it('resolves to a null task when the task no longer exists', async () => {
      mockGetRecentNotificationMatches.mockReturnValue([createMockMatch()]);
      mockTaskRepo.getTask.mockResolvedValue(null);

      const handler = getHandler('notification-match:listRecent');
      const result = (await handler(null)) as Array<{ task: unknown }>;
      const [first] = result;

      expect(first).toBeDefined();
      expect(first?.task).toBeNull();
    });

    it('returns an empty array when there are no recent matches', async () => {
      mockGetRecentNotificationMatches.mockReturnValue([]);

      const handler = getHandler('notification-match:listRecent');
      const result = await handler(null);

      expect(result).toEqual([]);
      expect(mockTaskRepo.getTask).not.toHaveBeenCalled();
    });
  });
});
