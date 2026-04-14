/**
 * Pomodoro IPC Handler Tests
 */

import {
  createAllMocks,
  castMocksToReal,
  buildHandlerDeps,
  clearHandlerRegistry,
  invokeHandler,
  type AllMocks,
} from './test-utils';

// Mock electron with handler registry
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('electron', () => ({
  ipcMain: require('./test-utils').createMockIpcMain(),
  BrowserWindow: {
    getAllWindows: jest.fn(() => []),
  },
  app: {
    getPath: jest.fn((name: string) => `/mock/${name}`),
  },
}));

import {
  registerPomodoroHandlers,
  unregisterPomodoroHandlers,
} from '../../handlers/pomodoro-handlers';
import type { PomodoroSession } from '@notecove/shared';

describe('Pomodoro IPC Handlers', () => {
  let mocks: AllMocks;

  beforeEach(() => {
    clearHandlerRegistry();
    mocks = createAllMocks();
    const deps = buildHandlerDeps(castMocksToReal(mocks));
    registerPomodoroHandlers(deps as any);
  });

  afterEach(() => {
    unregisterPomodoroHandlers();
  });

  describe('pomodoro:saveSession', () => {
    it('saves a session to the database', async () => {
      const mockEvent = {} as any;
      const session: PomodoroSession = {
        id: 'test-session-1',
        sdId: 'test-sd',
        startTime: 1000000,
        endTime: 1025000,
        wordCount: 247,
        sessionType: 'work',
      };

      await invokeHandler('pomodoro:saveSession', mockEvent, session);

      expect(mocks.database.saveSession).toHaveBeenCalledWith(session);
    });
  });

  describe('pomodoro:getSessions', () => {
    it('returns sessions from the database', async () => {
      const mockEvent = {} as any;
      const mockSessions: PomodoroSession[] = [
        {
          id: 'session-1',
          sdId: 'test-sd',
          startTime: 1025000,
          endTime: 1050000,
          wordCount: 100,
          sessionType: 'work',
        },
      ];
      mocks.database.getSessions!.mockResolvedValue(mockSessions);

      const result = await invokeHandler('pomodoro:getSessions', mockEvent, 'test-sd', 20);

      expect(mocks.database.getSessions).toHaveBeenCalledWith('test-sd', 20);
      expect(result).toEqual(mockSessions);
    });

    it('uses default limit of 100 when not specified', async () => {
      const mockEvent = {} as any;
      mocks.database.getSessions!.mockResolvedValue([]);

      await invokeHandler('pomodoro:getSessions', mockEvent, 'test-sd');

      expect(mocks.database.getSessions).toHaveBeenCalledWith('test-sd', 100);
    });
  });
});
