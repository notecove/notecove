/**
 * Notification Rule IPC Handler Tests
 *
 * CRUD for the local-only (never synced) NotificationRuleRepository, consumed by the
 * Settings UI (Notifications tab). See gh#124.
 */
import type { HandlerContext } from '../types';
import type { NotificationRule } from '../../../database/notification-rule-repository';

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
}));

import { ipcMain } from 'electron';
import {
  registerNotificationRuleHandlers,
  unregisterNotificationRuleHandlers,
} from '../notification-rule-handlers';

const mockIpcMain = ipcMain as jest.Mocked<typeof ipcMain>;

function createMockRule(overrides: Partial<NotificationRule> = {}): NotificationRule {
  return {
    id: 'rule-1',
    projectId: 'proj-1',
    name: 'Test Rule',
    fromFilterJson: null,
    toFilterJson: null,
    notifyOnCatchup: false,
    enabled: true,
    broken: false,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

describe('Notification Rule Handlers', () => {
  let mockRuleRepo: {
    create: jest.Mock;
    listByProject: jest.Mock;
    update: jest.Mock;
    setEnabled: jest.Mock;
    remove: jest.Mock;
  };
  let mockDatabase: { getNotificationRuleRepository: jest.Mock };
  let broadcastToAll: jest.Mock;
  let mockContext: HandlerContext;

  beforeEach(() => {
    jest.clearAllMocks();
    mockRuleRepo = {
      create: jest.fn(),
      listByProject: jest.fn(),
      update: jest.fn(),
      setEnabled: jest.fn(),
      remove: jest.fn(),
    };
    mockDatabase = {
      getNotificationRuleRepository: jest.fn().mockReturnValue(mockRuleRepo),
    };
    broadcastToAll = jest.fn();
    mockContext = {
      database: mockDatabase,
      broadcastToAll,
    } as unknown as HandlerContext;
  });

  function getHandler(channel: string) {
    registerNotificationRuleHandlers(mockContext);
    const calls = (mockIpcMain.handle as jest.Mock).mock.calls as [
      string,
      (...args: unknown[]) => unknown,
    ][];
    const call = calls.find(([c]) => c === channel);
    if (!call) throw new Error(`Handler not registered: ${channel}`);
    return call[1];
  }

  it('registers the listByProject, create, update, setEnabled, and remove channels', () => {
    registerNotificationRuleHandlers(mockContext);
    expect(mockIpcMain.handle).toHaveBeenCalledWith(
      'notification-rule:listByProject',
      expect.any(Function)
    );
    expect(mockIpcMain.handle).toHaveBeenCalledWith(
      'notification-rule:create',
      expect.any(Function)
    );
    expect(mockIpcMain.handle).toHaveBeenCalledWith(
      'notification-rule:update',
      expect.any(Function)
    );
    expect(mockIpcMain.handle).toHaveBeenCalledWith(
      'notification-rule:setEnabled',
      expect.any(Function)
    );
    expect(mockIpcMain.handle).toHaveBeenCalledWith(
      'notification-rule:remove',
      expect.any(Function)
    );
  });

  it('unregisters all five channels', () => {
    unregisterNotificationRuleHandlers();
    expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('notification-rule:listByProject');
    expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('notification-rule:create');
    expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('notification-rule:update');
    expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('notification-rule:setEnabled');
    expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('notification-rule:remove');
  });

  describe('notification-rule:listByProject', () => {
    it('returns the rules for the given project', async () => {
      const rules = [createMockRule()];
      mockRuleRepo.listByProject.mockResolvedValue(rules);

      const handler = getHandler('notification-rule:listByProject');
      const result = await handler(null, 'proj-1');

      expect(mockRuleRepo.listByProject).toHaveBeenCalledWith('proj-1');
      expect(result).toEqual(rules);
    });
  });

  describe('notification-rule:create', () => {
    it('creates a rule and broadcasts an update for its project', async () => {
      const input = {
        projectId: 'proj-1',
        name: 'New Rule',
        fromFilterJson: null,
        toFilterJson: '{"stateIds":["done"]}',
        notifyOnCatchup: true,
        enabled: true,
      };
      const created = createMockRule(input);
      mockRuleRepo.create.mockResolvedValue(created);

      const handler = getHandler('notification-rule:create');
      const result = await handler(null, input);

      expect(mockRuleRepo.create).toHaveBeenCalledWith(input);
      expect(result).toEqual(created);
      expect(broadcastToAll).toHaveBeenCalledWith('notification-rule:updated', {
        projectId: 'proj-1',
      });
    });
  });

  describe('notification-rule:update', () => {
    it('updates a rule and broadcasts an update for its project', async () => {
      const handler = getHandler('notification-rule:update');
      const patch = { name: 'Renamed' };
      await handler(null, 'rule-1', 'proj-1', patch);

      expect(mockRuleRepo.update).toHaveBeenCalledWith('rule-1', patch);
      expect(broadcastToAll).toHaveBeenCalledWith('notification-rule:updated', {
        projectId: 'proj-1',
      });
    });
  });

  describe('notification-rule:setEnabled', () => {
    it('toggles enabled and broadcasts an update for its project', async () => {
      const handler = getHandler('notification-rule:setEnabled');
      await handler(null, 'rule-1', 'proj-1', false);

      expect(mockRuleRepo.setEnabled).toHaveBeenCalledWith('rule-1', false);
      expect(broadcastToAll).toHaveBeenCalledWith('notification-rule:updated', {
        projectId: 'proj-1',
      });
    });
  });

  describe('notification-rule:remove', () => {
    it('removes a rule and broadcasts an update for its project', async () => {
      const handler = getHandler('notification-rule:remove');
      await handler(null, 'rule-1', 'proj-1');

      expect(mockRuleRepo.remove).toHaveBeenCalledWith('rule-1');
      expect(broadcastToAll).toHaveBeenCalledWith('notification-rule:updated', {
        projectId: 'proj-1',
      });
    });
  });
});
