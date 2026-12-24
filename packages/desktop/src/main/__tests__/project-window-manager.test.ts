/**
 * Tests for ProjectWindowManager
 * Phase 2.1: Window State Management
 * Phase 2.3: Window State Persistence
 */

import { BrowserWindow } from 'electron';

// NODE_ENV=test (set by Jest) is itself a headless signal, so drive the decision explicitly.
// The helper's own env logic is covered in headless.test.ts.
let mockHeadless = false;
jest.mock('../headless', () => ({ isHeadlessTestRun: () => mockHeadless }));
import { ProjectWindowManager } from '../project-window-manager';
import type { Database } from '@notecove/shared';
import { AppStateKey } from '@notecove/shared';
import { createMockDatabaseAsReal } from './test-utils';

// Mock Electron BrowserWindow
jest.mock('electron', () => ({
  BrowserWindow: jest.fn(() => ({
    id: Math.floor(Math.random() * 10000),
    isDestroyed: jest.fn(() => false),
    focus: jest.fn(),
    close: jest.fn(),
    on: jest.fn(),
    removeListener: jest.fn(),
  })),
  app: {
    getPath: jest.fn(() => '/mock/app/path'),
  },
}));

// Mock database with stateful storage
function createStatefulMockDatabase(): Database {
  const stateStorage = new Map<string, string>();

  return createMockDatabaseAsReal({
    getState: jest.fn(async (key: AppStateKey) => {
      return stateStorage.get(key) ?? null;
    }),
    setState: jest.fn(async (key: AppStateKey, value: string) => {
      stateStorage.set(key, value);
    }),
  });
}

describe('ProjectWindowManager', () => {
  let manager: ProjectWindowManager;

  beforeEach(() => {
    manager = new ProjectWindowManager();
    jest.clearAllMocks();
  });

  describe('openProjectWindow', () => {
    it('should create a new window for a project', () => {
      const mockWindow = new BrowserWindow();
      const projectId = 'test-project-1';

      manager.openProjectWindow(projectId, mockWindow);

      expect(manager.hasProjectWindow(projectId)).toBe(true);
      expect(manager.getProjectWindow(projectId)).toBe(mockWindow);
    });

    it('should return existing window if project already has a window', () => {
      const mockWindow1 = new BrowserWindow();
      const mockWindow2 = new BrowserWindow();
      const projectId = 'test-project-1';

      manager.openProjectWindow(projectId, mockWindow1);
      const result = manager.openProjectWindow(projectId, mockWindow2);

      expect(result).toBe(mockWindow1);
      expect(manager.getProjectWindow(projectId)).toBe(mockWindow1);
    });

    it('does not focus the existing window in a headless test run', () => {
      mockHeadless = true;
      const mockWindow = new BrowserWindow();
      manager.openProjectWindow('test-project-1', mockWindow);
      manager.openProjectWindow('test-project-1', mockWindow);
      expect(mockWindow.focus).not.toHaveBeenCalled();
    });

    it('should focus existing window instead of creating duplicate', () => {
      mockHeadless = false;
      const mockWindow = new BrowserWindow();
      const projectId = 'test-project-1';

      manager.openProjectWindow(projectId, mockWindow);
      manager.openProjectWindow(projectId, mockWindow);

      expect(mockWindow.focus).toHaveBeenCalled();
    });
  });

  describe('closeProjectWindow', () => {
    it('should remove window from tracking when closed', () => {
      const mockWindow = new BrowserWindow();
      const projectId = 'test-project-1';

      manager.openProjectWindow(projectId, mockWindow);
      manager.closeProjectWindow(projectId);

      expect(manager.hasProjectWindow(projectId)).toBe(false);
      expect(manager.getProjectWindow(projectId)).toBeUndefined();
    });

    it('should do nothing if project has no window', () => {
      expect(() => {
        manager.closeProjectWindow('nonexistent-project');
      }).not.toThrow();
    });
  });

  describe('getProjectWindow', () => {
    it('should return window for project', () => {
      const mockWindow = new BrowserWindow();
      const projectId = 'test-project-1';

      manager.openProjectWindow(projectId, mockWindow);

      expect(manager.getProjectWindow(projectId)).toBe(mockWindow);
    });

    it('should return undefined for project with no window', () => {
      expect(manager.getProjectWindow('nonexistent-project')).toBeUndefined();
    });
  });

  describe('hasProjectWindow', () => {
    it('should return true if project has window', () => {
      const mockWindow = new BrowserWindow();
      const projectId = 'test-project-1';

      manager.openProjectWindow(projectId, mockWindow);

      expect(manager.hasProjectWindow(projectId)).toBe(true);
    });

    it('should return false if project has no window', () => {
      expect(manager.hasProjectWindow('nonexistent-project')).toBe(false);
    });
  });

  describe('getAllProjectWindows', () => {
    it('should return map of all project windows', () => {
      const mockWindow1 = new BrowserWindow();
      const mockWindow2 = new BrowserWindow();
      const projectId1 = 'test-project-1';
      const projectId2 = 'test-project-2';

      manager.openProjectWindow(projectId1, mockWindow1);
      manager.openProjectWindow(projectId2, mockWindow2);

      const windows = manager.getAllProjectWindows();

      expect(windows.size).toBe(2);
      expect(windows.get(projectId1)).toBe(mockWindow1);
      expect(windows.get(projectId2)).toBe(mockWindow2);
    });

    it('should return empty map if no windows', () => {
      const windows = manager.getAllProjectWindows();

      expect(windows.size).toBe(0);
    });
  });

  describe('window closed event', () => {
    it('should cleanup when window is closed', () => {
      const mockWindow = new BrowserWindow();
      const projectId = 'test-project-1';
      let closedHandler: (() => void) | undefined;

      // Capture the 'closed' event handler
      (mockWindow.on as any).mockImplementation((event: string, handler: () => void) => {
        if (event === 'closed') {
          closedHandler = handler;
        }
      });

      manager.openProjectWindow(projectId, mockWindow);

      expect(closedHandler).toBeDefined();
      expect(manager.hasProjectWindow(projectId)).toBe(true);

      // Simulate window close
      closedHandler!();

      expect(manager.hasProjectWindow(projectId)).toBe(false);
    });
  });

  describe('multiple windows', () => {
    it('should track multiple project windows simultaneously', () => {
      const projects = ['proj-1', 'proj-2', 'proj-3'];
      const windows = projects.map(() => new BrowserWindow());

      projects.forEach((projectId, index) => {
        manager.openProjectWindow(projectId, windows[index]!);
      });

      expect(manager.getAllProjectWindows().size).toBe(3);
      projects.forEach((projectId) => {
        expect(manager.hasProjectWindow(projectId)).toBe(true);
      });
    });
  });

  describe('view mode persistence', () => {
    let mockDb: Database;

    beforeEach(() => {
      mockDb = createStatefulMockDatabase();
      manager.setDatabase(mockDb);
    });

    it('should return default view mode (kanban) when no state saved', async () => {
      const projectId = 'test-project-1';

      const viewMode = await manager.getViewMode(projectId);

      expect(viewMode).toBe('kanban');
    });

    it('should save and retrieve view mode', async () => {
      const projectId = 'test-project-1';

      await manager.setViewMode(projectId, 'list');
      const viewMode = await manager.getViewMode(projectId);

      expect(viewMode).toBe('list');
      expect(mockDb.setState).toHaveBeenCalledWith(
        AppStateKey.ProjectWindowStates,
        expect.stringContaining(projectId)
      );
    });

    it('should persist view mode for multiple projects independently', async () => {
      const project1 = 'proj-1';
      const project2 = 'proj-2';

      await manager.setViewMode(project1, 'kanban');
      await manager.setViewMode(project2, 'list');

      expect(await manager.getViewMode(project1)).toBe('kanban');
      expect(await manager.getViewMode(project2)).toBe('list');
    });

    it('should handle missing database gracefully', async () => {
      const managerWithoutDb = new ProjectWindowManager();
      const projectId = 'test-project-1';

      // Should not throw
      await expect(managerWithoutDb.setViewMode(projectId, 'list')).resolves.not.toThrow();

      // Should return default
      await expect(managerWithoutDb.getViewMode(projectId)).resolves.toBe('kanban');
    });
  });

  describe('selected board persistence', () => {
    let mockDb: Database;

    beforeEach(() => {
      mockDb = createStatefulMockDatabase();
      manager.setDatabase(mockDb);
    });

    it('should return undefined when no board selection saved', async () => {
      const projectId = 'test-project-1';

      const selectedBoardId = await manager.getSelectedBoardId(projectId);

      expect(selectedBoardId).toBeUndefined();
    });

    it('should save and retrieve selected board id', async () => {
      const projectId = 'test-project-1';

      await manager.setSelectedBoardId(projectId, 'board-abc');
      const selectedBoardId = await manager.getSelectedBoardId(projectId);

      expect(selectedBoardId).toBe('board-abc');
      expect(mockDb.setState).toHaveBeenCalledWith(
        AppStateKey.ProjectWindowStates,
        expect.stringContaining(projectId)
      );
    });

    it('should persist selected board id for multiple projects independently', async () => {
      const project1 = 'proj-1';
      const project2 = 'proj-2';

      await manager.setSelectedBoardId(project1, 'board-1');
      await manager.setSelectedBoardId(project2, 'board-2');

      expect(await manager.getSelectedBoardId(project1)).toBe('board-1');
      expect(await manager.getSelectedBoardId(project2)).toBe('board-2');
    });

    it('should not clobber viewMode when setting selected board id, and vice versa', async () => {
      const projectId = 'test-project-1';

      await manager.setViewMode(projectId, 'list');
      await manager.setSelectedBoardId(projectId, 'board-xyz');

      expect(await manager.getViewMode(projectId)).toBe('list');
      expect(await manager.getSelectedBoardId(projectId)).toBe('board-xyz');

      await manager.setSelectedBoardId(projectId, 'board-updated');

      expect(await manager.getViewMode(projectId)).toBe('list');
      expect(await manager.getSelectedBoardId(projectId)).toBe('board-updated');
    });

    it('should handle missing database gracefully', async () => {
      const managerWithoutDb = new ProjectWindowManager();
      const projectId = 'test-project-1';

      // Should not throw
      await expect(
        managerWithoutDb.setSelectedBoardId(projectId, 'board-abc')
      ).resolves.not.toThrow();

      // Should return default (undefined)
      await expect(managerWithoutDb.getSelectedBoardId(projectId)).resolves.toBeUndefined();
    });
  });

  describe('concurrent preference writes (gh#115)', () => {
    let mockDb: Database;

    beforeEach(() => {
      mockDb = createStatefulMockDatabase();
      manager.setDatabase(mockDb);
    });

    it('does not lose a write when setViewMode and setSelectedBoardId race', async () => {
      const projectId = 'proj-race';

      // Fired back-to-back with no await in between: without serialized
      // read-modify-write, both read the same pre-update state and the
      // second write silently clobbers the first.
      const viewModePromise = manager.setViewMode(projectId, 'list');
      const boardIdPromise = manager.setSelectedBoardId(projectId, 'board-1');
      await Promise.all([viewModePromise, boardIdPromise]);

      expect(await manager.getViewMode(projectId)).toBe('list');
      expect(await manager.getSelectedBoardId(projectId)).toBe('board-1');
    });

    it('does not lose a write when a read races a write', async () => {
      const projectId = 'proj-race-2';
      await manager.setViewMode(projectId, 'list');

      const writePromise = manager.setSelectedBoardId(projectId, 'board-2');
      const readPromise = manager.getViewMode(projectId);
      await Promise.all([writePromise, readPromise]);

      expect(await manager.getViewMode(projectId)).toBe('list');
      expect(await manager.getSelectedBoardId(projectId)).toBe('board-2');
    });
  });

  describe('persistence errors propagate instead of being swallowed (gh#115)', () => {
    it('rejects setViewMode when the database write fails', async () => {
      const failingDb = createStatefulMockDatabase();
      (failingDb.setState as jest.Mock).mockRejectedValue(new Error('disk full'));
      manager.setDatabase(failingDb);

      await expect(manager.setViewMode('proj-1', 'list')).rejects.toThrow('disk full');
    });

    it('rejects getViewMode when the database read fails', async () => {
      const failingDb = createStatefulMockDatabase();
      (failingDb.getState as jest.Mock).mockRejectedValue(new Error('disk full'));
      manager.setDatabase(failingDb);

      await expect(manager.getViewMode('proj-1')).rejects.toThrow('disk full');
    });

    it('rejects setSelectedBoardId when the database write fails', async () => {
      const failingDb = createStatefulMockDatabase();
      (failingDb.setState as jest.Mock).mockRejectedValue(new Error('disk full'));
      manager.setDatabase(failingDb);

      await expect(manager.setSelectedBoardId('proj-1', 'board-1')).rejects.toThrow('disk full');
    });

    it('rejects getSelectedBoardId when the database read fails', async () => {
      const failingDb = createStatefulMockDatabase();
      (failingDb.getState as jest.Mock).mockRejectedValue(new Error('disk full'));
      manager.setDatabase(failingDb);

      await expect(manager.getSelectedBoardId('proj-1')).rejects.toThrow('disk full');
    });

    it('does not block a later operation after an earlier one fails', async () => {
      const failingDb = createStatefulMockDatabase();
      (failingDb.setState as jest.Mock).mockRejectedValueOnce(new Error('disk full'));
      manager.setDatabase(failingDb);

      await expect(manager.setViewMode('proj-1', 'list')).rejects.toThrow('disk full');

      // The lock must not be left stuck in a rejected state for subsequent calls.
      await expect(manager.setSelectedBoardId('proj-1', 'board-1')).resolves.not.toThrow();
      expect(await manager.getSelectedBoardId('proj-1')).toBe('board-1');
    });
  });
});
