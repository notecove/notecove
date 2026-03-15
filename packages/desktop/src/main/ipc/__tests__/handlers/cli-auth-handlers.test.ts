/**
 * CLI Auth Handlers Tests
 *
 * Tests for CLI authorization IPC handlers.
 * These handlers use a standalone registration pattern with a lazy DB getter.
 */

// Capture handler registrations
const handleRegistry = new Map<string, (...args: unknown[]) => unknown>();
const onListeners = new Map<string, (...args: unknown[]) => void>();

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn((channel: string, handler: (...args: unknown[]) => unknown) => {
      handleRegistry.set(channel, handler);
    }),
    removeHandler: jest.fn((channel: string) => {
      handleRegistry.delete(channel);
    }),
    on: jest.fn((channel: string, handler: (...args: unknown[]) => void) => {
      onListeners.set(channel, handler);
    }),
  },
}));

const mockListCLIAuthorizations = jest.fn();
const mockRevokeCLIAuthorization = jest.fn();
const mockStoreCLIAuthorization = jest.fn();

jest.mock('../../../cli-auth/cli-auth-store.js', () => ({
  listCLIAuthorizations: (...args: unknown[]) => mockListCLIAuthorizations(...args),
  revokeCLIAuthorization: (...args: unknown[]) => mockRevokeCLIAuthorization(...args),
  storeCLIAuthorization: (...args: unknown[]) => mockStoreCLIAuthorization(...args),
}));

const mockApproveCLIAuthRequest = jest.fn();
const mockDenyCLIAuthRequest = jest.fn();

jest.mock('../../../cli-auth/cli-auth-handler.js', () => ({
  approveCLIAuthRequest: (...args: unknown[]) => mockApproveCLIAuthRequest(...args),
  denyCLIAuthRequest: (...args: unknown[]) => mockDenyCLIAuthRequest(...args),
}));

import { registerCLIAuthHandlers } from '../../handlers/cli-auth-handlers';

async function invokeLocal<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
  const handler = handleRegistry.get(channel);
  if (!handler) {
    throw new Error(`Handler for "${channel}" not registered`);
  }
  return (await handler(...args)) as T;
}

describe('CLI Auth Handlers', () => {
  let mockDb: { exec: jest.Mock };
  let getDb: jest.Mock;

  beforeEach(() => {
    handleRegistry.clear();
    onListeners.clear();
    jest.clearAllMocks();

    mockDb = { exec: jest.fn() };
    getDb = jest.fn().mockReturnValue(mockDb);

    // Set NODE_ENV to test so cli-auth:store is registered
    const originalEnv = process.env['NODE_ENV'];
    process.env['NODE_ENV'] = 'test';
    registerCLIAuthHandlers(getDb);
    process.env['NODE_ENV'] = originalEnv;
  });

  afterEach(() => {
    handleRegistry.clear();
    onListeners.clear();
  });

  describe('cli-auth:list', () => {
    it('returns authorizations from database', async () => {
      const mockAuths = [
        { cwd: '/project1', scope: 'full', createdAt: 1000 },
        { cwd: '/project2', scope: 'read', createdAt: 2000 },
      ];
      mockListCLIAuthorizations.mockResolvedValue(mockAuths);

      const result = await invokeLocal('cli-auth:list');

      expect(mockListCLIAuthorizations).toHaveBeenCalledWith(mockDb);
      expect(result).toEqual(mockAuths);
    });

    it('returns empty array when database is null', async () => {
      getDb.mockReturnValue(null);
      handleRegistry.clear();
      onListeners.clear();
      registerCLIAuthHandlers(getDb);

      const result = await invokeLocal('cli-auth:list');

      expect(result).toEqual([]);
      expect(mockListCLIAuthorizations).not.toHaveBeenCalled();
    });
  });

  describe('cli-auth:revoke', () => {
    it('calls revokeCLIAuthorization with cwd', async () => {
      mockRevokeCLIAuthorization.mockResolvedValue(undefined);
      const mockEvent = {};

      await invokeLocal('cli-auth:revoke', mockEvent, '/project1');

      expect(mockRevokeCLIAuthorization).toHaveBeenCalledWith(mockDb, '/project1');
    });

    it('does nothing when database is null', async () => {
      getDb.mockReturnValue(null);
      handleRegistry.clear();
      onListeners.clear();
      registerCLIAuthHandlers(getDb);

      await invokeLocal('cli-auth:revoke', {}, '/project1');

      expect(mockRevokeCLIAuthorization).not.toHaveBeenCalled();
    });
  });

  describe('cli-auth:store (test-only)', () => {
    it('is registered when NODE_ENV is test', () => {
      expect(handleRegistry.has('cli-auth:store')).toBe(true);
    });

    it('stores CLI authorization', async () => {
      mockStoreCLIAuthorization.mockResolvedValue(undefined);
      const auth = {
        sharedSecret: 'secret123',
        cwd: '/project1',
        scope: 'full',
        createdAt: Date.now(),
      };

      await invokeLocal('cli-auth:store', {}, auth);

      expect(mockStoreCLIAuthorization).toHaveBeenCalledWith(mockDb, {
        sharedSecret: 'secret123',
        cwd: '/project1',
        scope: 'full',
        createdAt: auth.createdAt,
      });
    });
  });

  describe('cli-auth-approve (ipcMain.on)', () => {
    it('calls approveCLIAuthRequest with db and requestId', () => {
      mockApproveCLIAuthRequest.mockResolvedValue(undefined);
      const handler = onListeners.get('cli-auth-approve');
      expect(handler).toBeDefined();

      handler!({}, 'request-123');

      expect(mockApproveCLIAuthRequest).toHaveBeenCalledWith(mockDb, 'request-123');
    });

    it('does nothing when database is null', () => {
      getDb.mockReturnValue(null);
      handleRegistry.clear();
      onListeners.clear();
      registerCLIAuthHandlers(getDb);

      const handler = onListeners.get('cli-auth-approve');
      handler!({}, 'request-123');

      expect(mockApproveCLIAuthRequest).not.toHaveBeenCalled();
    });
  });

  describe('cli-auth-deny (ipcMain.on)', () => {
    it('calls denyCLIAuthRequest with requestId', () => {
      const handler = onListeners.get('cli-auth-deny');
      expect(handler).toBeDefined();

      handler!({}, 'request-456');

      expect(mockDenyCLIAuthRequest).toHaveBeenCalledWith('request-456');
    });
  });
});
