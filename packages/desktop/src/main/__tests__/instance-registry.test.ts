import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { InstanceRegistry } from '../instance-registry';
import type { RunningInstanceInfo } from '@notecove/shared/types/instance-types';

// Mock the paths module before importing it
let testDir: string;

jest.mock('@notecove/shared/constants/paths', () => ({
  getInstanceRegistryDir: jest.fn(() => testDir),
  getInstanceFilePath: jest.fn((instanceId: string) => path.join(testDir, `${instanceId}.json`)),
  getSocketDir: jest.fn(),
  getSocketPath: jest.fn(),
}));

// Import after mocking - using require because jest.mock() requires hoisting
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getInstanceFilePath } = require('@notecove/shared/constants/paths') as {
  getInstanceFilePath: (instanceId: string) => string;
};

// Mock electron app
jest.mock('electron', () => ({
  app: {
    getVersion: () => '0.3.0',
  },
}));

describe('InstanceRegistry', () => {
  beforeEach(async () => {
    // Create a temporary test directory
    testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'notecove-instance-test-'));
  });

  afterEach(async () => {
    // Clean up test directory
    try {
      await fs.rm(testDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }

    jest.restoreAllMocks();
  });

  describe('register', () => {
    it('should create registry file with instance info', async () => {
      const registry = new InstanceRegistry('test-instance-1', 'profile-1', 'Test Profile');
      const socketPath = '/tmp/test.sock';

      await registry.register(socketPath);

      const filePath = getInstanceFilePath('test-instance-1');
      const content = await fs.readFile(filePath, 'utf-8');
      const info: RunningInstanceInfo = JSON.parse(content);

      expect(info.instanceId).toBe('test-instance-1');
      expect(info.profileId).toBe('profile-1');
      expect(info.profileName).toBe('Test Profile');
      expect(info.pid).toBe(process.pid);
      expect(info.socketPath).toBe(socketPath);
      expect(info.version).toBe('0.3.0');
      expect(info.startedAt).toBeGreaterThan(0);
    });

    it('should create registry directory if it does not exist', async () => {
      // Remove the directory
      await fs.rm(testDir, { recursive: true, force: true });

      const registry = new InstanceRegistry('test-instance-2', 'profile-1', 'Test Profile');
      await registry.register('/tmp/test.sock');

      // Directory should exist now
      const dirExists = await fs
        .access(testDir)
        .then(() => true)
        .catch(() => false);
      expect(dirExists).toBe(true);
    });
  });

  describe('unregister', () => {
    it('should remove registry file', async () => {
      const registry = new InstanceRegistry('test-instance-3', 'profile-1', 'Test Profile');
      await registry.register('/tmp/test.sock');

      const filePath = getInstanceFilePath('test-instance-3');
      let fileExists = await fs
        .access(filePath)
        .then(() => true)
        .catch(() => false);
      expect(fileExists).toBe(true);

      await registry.unregister();

      fileExists = await fs
        .access(filePath)
        .then(() => true)
        .catch(() => false);
      expect(fileExists).toBe(false);
    });

    it('should not throw if file already deleted', async () => {
      const registry = new InstanceRegistry('test-instance-4', 'profile-1', 'Test Profile');
      await registry.register('/tmp/test.sock');

      const filePath = getInstanceFilePath('test-instance-4');
      await fs.unlink(filePath);

      // Should not throw
      await expect(registry.unregister()).resolves.not.toThrow();
    });
  });

  describe('listInstances', () => {
    it('should return empty array when no instances registered', async () => {
      const instances = await InstanceRegistry.listInstances();
      expect(instances).toEqual([]);
    });

    it('should list all registered instances', async () => {
      const registry1 = new InstanceRegistry('instance-1', 'profile-1', 'Profile 1');
      const registry2 = new InstanceRegistry('instance-2', 'profile-2', 'Profile 2');

      await registry1.register('/tmp/sock1.sock');
      await registry2.register('/tmp/sock2.sock');

      const instances = await InstanceRegistry.listInstances();

      expect(instances).toHaveLength(2);
      expect(instances.map((i) => i.instanceId)).toContain('instance-1');
      expect(instances.map((i) => i.instanceId)).toContain('instance-2');
    });

    it('should skip invalid JSON files', async () => {
      const registry = new InstanceRegistry('instance-valid', 'profile-1', 'Profile 1');
      await registry.register('/tmp/sock.sock');

      // Create an invalid JSON file
      const invalidPath = path.join(testDir, 'invalid.json');
      await fs.writeFile(invalidPath, 'not valid json', 'utf-8');

      const instances = await InstanceRegistry.listInstances();

      // Should only return the valid instance
      expect(instances).toHaveLength(1);
      expect(instances[0]!.instanceId).toBe('instance-valid');
    });

    it('should skip non-JSON files', async () => {
      const registry = new InstanceRegistry('instance-valid', 'profile-1', 'Profile 1');
      await registry.register('/tmp/sock.sock');

      // Create a non-JSON file
      const txtPath = path.join(testDir, 'readme.txt');
      await fs.writeFile(txtPath, 'some text', 'utf-8');

      const instances = await InstanceRegistry.listInstances();

      // Should only return the valid instance
      expect(instances).toHaveLength(1);
      expect(instances[0]!.instanceId).toBe('instance-valid');
    });
  });

  describe('isInstanceAlive', () => {
    it('should return true for current process', () => {
      const info: RunningInstanceInfo = {
        instanceId: 'test',
        profileId: 'profile-1',
        profileName: 'Test',
        pid: process.pid,
        socketPath: '/tmp/test.sock',
        startedAt: Date.now(),
        version: '0.3.0',
      };

      expect(InstanceRegistry.isInstanceAlive(info)).toBe(true);
    });

    it('should return false for non-existent process', () => {
      // Use a very high PID that likely doesn't exist
      const info: RunningInstanceInfo = {
        instanceId: 'test',
        profileId: 'profile-1',
        profileName: 'Test',
        pid: 9999999,
        socketPath: '/tmp/test.sock',
        startedAt: Date.now(),
        version: '0.3.0',
      };

      expect(InstanceRegistry.isInstanceAlive(info)).toBe(false);
    });
  });

  describe('cleanupStale', () => {
    it('should remove files for dead instances', async () => {
      // Create instance with current PID (alive)
      const aliveRegistry = new InstanceRegistry('alive-instance', 'profile-1', 'Profile 1');
      await aliveRegistry.register('/tmp/alive.sock');

      // Create instance with non-existent PID (stale)
      const staleInfo: RunningInstanceInfo = {
        instanceId: 'stale-instance',
        profileId: 'profile-2',
        profileName: 'Profile 2',
        pid: 9999999,
        socketPath: '/tmp/stale.sock',
        startedAt: Date.now(),
        version: '0.3.0',
      };
      const stalePath = getInstanceFilePath('stale-instance');
      await fs.writeFile(stalePath, JSON.stringify(staleInfo, null, 2), 'utf-8');

      // Verify both files exist
      let aliveExists = await fs
        .access(getInstanceFilePath('alive-instance'))
        .then(() => true)
        .catch(() => false);
      let staleExists = await fs
        .access(stalePath)
        .then(() => true)
        .catch(() => false);
      expect(aliveExists).toBe(true);
      expect(staleExists).toBe(true);

      // Clean up stale instances
      await InstanceRegistry.cleanupStale();

      // Alive should still exist, stale should be removed
      aliveExists = await fs
        .access(getInstanceFilePath('alive-instance'))
        .then(() => true)
        .catch(() => false);
      staleExists = await fs
        .access(stalePath)
        .then(() => true)
        .catch(() => false);

      expect(aliveExists).toBe(true);
      expect(staleExists).toBe(false);
    });

    it('should not throw if cleanup fails', async () => {
      // Should not throw even if directory doesn't exist
      await expect(InstanceRegistry.cleanupStale()).resolves.not.toThrow();
    });
  });
});
