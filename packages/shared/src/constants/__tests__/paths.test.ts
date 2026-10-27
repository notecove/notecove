/**
 * Tests for path constants
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import os from 'os';
import path from 'path';
import {
  getInstanceRegistryDir,
  getInstanceFilePath,
  getSocketDir,
  getSocketPath,
} from '../paths.js';

describe('Path Constants', () => {
  const originalPlatform = process.platform;
  const originalEnv = process.env;

  beforeEach(() => {
    // Reset environment
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    // Restore original platform
    Object.defineProperty(process, 'platform', {
      value: originalPlatform,
      writable: true,
      configurable: true,
    });
    // Restore original environment
    process.env = originalEnv;
  });

  describe('getInstanceRegistryDir', () => {
    it('should return correct path for macOS', () => {
      Object.defineProperty(process, 'platform', {
        value: 'darwin',
        writable: true,
        configurable: true,
      });

      const dir = getInstanceRegistryDir();
      expect(dir).toContain(path.join('Library', 'Application Support', 'Notecove', 'instances'));
      expect(dir).toContain(os.homedir());
    });

    it('should return correct path for Windows', () => {
      Object.defineProperty(process, 'platform', {
        value: 'win32',
        writable: true,
        configurable: true,
      });

      const dir = getInstanceRegistryDir();
      expect(dir).toContain('Notecove');
      expect(dir).toContain('instances');
    });

    it('should return correct path for Linux', () => {
      Object.defineProperty(process, 'platform', {
        value: 'linux',
        writable: true,
        configurable: true,
      });

      const dir = getInstanceRegistryDir();
      expect(dir).toBe(path.join(os.homedir(), '.config', 'notecove', 'instances'));
    });

    it('should return fallback path for unknown platform', () => {
      Object.defineProperty(process, 'platform', {
        value: 'unknown' as NodeJS.Platform,
        writable: true,
        configurable: true,
      });

      const dir = getInstanceRegistryDir();
      expect(dir).toBe(path.join(os.homedir(), '.notecove', 'instances'));
    });
  });

  describe('getInstanceFilePath', () => {
    it('should return path with instance ID and .json extension', () => {
      const instanceId = 'test-instance-123';
      const filePath = getInstanceFilePath(instanceId);

      expect(filePath).toContain('test-instance-123.json');
      expect(filePath).toContain(getInstanceRegistryDir());
    });

    it('should handle different instance IDs', () => {
      const instanceId1 = 'abc-123';
      const instanceId2 = 'xyz-789';

      const filePath1 = getInstanceFilePath(instanceId1);
      const filePath2 = getInstanceFilePath(instanceId2);

      expect(filePath1).not.toBe(filePath2);
      expect(filePath1).toContain('abc-123.json');
      expect(filePath2).toContain('xyz-789.json');
    });
  });

  describe('getSocketDir', () => {
    it('should return correct path for macOS', () => {
      Object.defineProperty(process, 'platform', {
        value: 'darwin',
        writable: true,
        configurable: true,
      });

      const dir = getSocketDir();
      expect(dir).toContain(path.join('Library', 'Application Support', 'Notecove', 'sockets'));
      expect(dir).toContain(os.homedir());
    });

    it('should return empty string for Windows', () => {
      Object.defineProperty(process, 'platform', {
        value: 'win32',
        writable: true,
        configurable: true,
      });

      const dir = getSocketDir();
      expect(dir).toBe('');
    });

    it('should return XDG_RUNTIME_DIR path for Linux when available', () => {
      Object.defineProperty(process, 'platform', {
        value: 'linux',
        writable: true,
        configurable: true,
      });
      process.env.XDG_RUNTIME_DIR = '/run/user/1000';

      const dir = getSocketDir();
      expect(dir).toBe(path.join('/run/user/1000', 'notecove'));
    });

    it('should return fallback path for Linux when XDG_RUNTIME_DIR not available', () => {
      Object.defineProperty(process, 'platform', {
        value: 'linux',
        writable: true,
        configurable: true,
      });
      delete process.env.XDG_RUNTIME_DIR;

      const dir = getSocketDir();
      expect(dir).toBe(path.join(os.homedir(), '.config', 'notecove', 'sockets'));
    });

    it('should return fallback path for unknown platform', () => {
      Object.defineProperty(process, 'platform', {
        value: 'unknown' as NodeJS.Platform,
        writable: true,
        configurable: true,
      });

      const dir = getSocketDir();
      expect(dir).toBe(path.join(os.homedir(), '.notecove', 'sockets'));
    });
  });

  describe('getSocketPath', () => {
    it('should return named pipe path for Windows', () => {
      Object.defineProperty(process, 'platform', {
        value: 'win32',
        writable: true,
        configurable: true,
      });

      const instanceId = 'test-123';
      const socketPath = getSocketPath(instanceId);

      expect(socketPath).toBe('\\\\.\\pipe\\notecove-test-123');
    });

    it('should return Unix socket path for macOS', () => {
      Object.defineProperty(process, 'platform', {
        value: 'darwin',
        writable: true,
        configurable: true,
      });

      const instanceId = 'test-123';
      const socketPath = getSocketPath(instanceId);

      expect(socketPath).toContain('test-123.sock');
      expect(socketPath).toContain(getSocketDir());
    });

    it('should return Unix socket path for Linux', () => {
      Object.defineProperty(process, 'platform', {
        value: 'linux',
        writable: true,
        configurable: true,
      });

      const instanceId = 'test-123';
      const socketPath = getSocketPath(instanceId);

      expect(socketPath).toContain('test-123.sock');
      expect(socketPath).toContain(getSocketDir());
    });

    it('should handle different instance IDs', () => {
      const instanceId1 = 'abc-123';
      const instanceId2 = 'xyz-789';

      const socketPath1 = getSocketPath(instanceId1);
      const socketPath2 = getSocketPath(instanceId2);

      expect(socketPath1).not.toBe(socketPath2);
      if (process.platform === 'win32') {
        expect(socketPath1).toContain('abc-123');
        expect(socketPath2).toContain('xyz-789');
      } else {
        expect(socketPath1).toContain('abc-123.sock');
        expect(socketPath2).toContain('xyz-789.sock');
      }
    });

    // macOS/BSD's sockaddr_un.sun_path is 104 bytes including the NUL terminator, so
    // bind()/connect() fail with ENAMETOOLONG past 103 characters. e2e tests generate
    // long, human-readable instance ids (tag + timestamp + parallel-worker suffix) that
    // can exceed this once combined with a real $HOME — e.g. cli-comment-sync.spec.ts
    // crashed the whole app at startup (fastify.listen threw, which is fatal per
    // index.ts) with instanceId
    // 'cli-comment-note-comment-1792882236521-01-w2' under 3 Playwright workers.
    it('should keep the socket path within the Unix domain socket length limit for a long instanceId', () => {
      Object.defineProperty(process, 'platform', {
        value: 'darwin',
        writable: true,
        configurable: true,
      });

      const longInstanceId = 'cli-comment-note-comment-1792882236521-01-w2';
      const socketPath = getSocketPath(longInstanceId);

      expect(socketPath.length).toBeLessThanOrEqual(103);
    });

    it('should deterministically shorten the same long instanceId to the same path', () => {
      const longInstanceId = 'a'.repeat(80);

      expect(getSocketPath(longInstanceId)).toBe(getSocketPath(longInstanceId));
    });

    it('should not collide when shortening two different long instanceIds that share a prefix', () => {
      const shared = 'a'.repeat(80);

      expect(getSocketPath(`${shared}-one`)).not.toBe(getSocketPath(`${shared}-two`));
    });

    it('should not shorten a Windows named pipe path regardless of instanceId length', () => {
      Object.defineProperty(process, 'platform', {
        value: 'win32',
        writable: true,
        configurable: true,
      });

      const longInstanceId = 'a'.repeat(80);

      expect(getSocketPath(longInstanceId)).toBe(`\\\\.\\pipe\\notecove-${longInstanceId}`);
    });

    // Shortening the filename (above) isn't enough when the socket *directory* is itself
    // already too long — e.g. a long $HOME, as happens under some sandboxed test runners and
    // potentially headless/server deployments with unusual home or data directories. Even a
    // maximally-shortened 16-char filename can't rescue a path whose directory portion alone
    // exceeds the limit.
    it('should fall back to a short path when the socket directory itself is too long', () => {
      Object.defineProperty(process, 'platform', {
        value: 'darwin',
        writable: true,
        configurable: true,
      });
      const homedirSpy = jest.spyOn(os, 'homedir').mockReturnValue(`/Users/${'a'.repeat(120)}`);

      try {
        const socketPath = getSocketPath('short-id');
        expect(socketPath.length).toBeLessThanOrEqual(103);
      } finally {
        homedirSpy.mockRestore();
      }
    });

    it('should deterministically fall back to the same short path for the same long home directory', () => {
      Object.defineProperty(process, 'platform', {
        value: 'darwin',
        writable: true,
        configurable: true,
      });
      const homedirSpy = jest.spyOn(os, 'homedir').mockReturnValue(`/Users/${'b'.repeat(120)}`);

      try {
        expect(getSocketPath('instance-one')).toBe(getSocketPath('instance-one'));
      } finally {
        homedirSpy.mockRestore();
      }
    });

    it('should not collide when two different long home directories both fall back', () => {
      Object.defineProperty(process, 'platform', {
        value: 'darwin',
        writable: true,
        configurable: true,
      });
      const homedirSpy = jest.spyOn(os, 'homedir');

      try {
        homedirSpy.mockReturnValue(`/Users/${'c'.repeat(120)}`);
        const pathForHomeOne = getSocketPath('same-instance-id');
        homedirSpy.mockReturnValue(`/Users/${'d'.repeat(120)}`);
        const pathForHomeTwo = getSocketPath('same-instance-id');

        expect(pathForHomeOne).not.toBe(pathForHomeTwo);
      } finally {
        homedirSpy.mockRestore();
      }
    });
  });
});
