import fs from 'fs';
import path from 'path';
import os from 'os';
import { findNotecoveConfig, writeNotecoveConfig, getConfigOrFail } from '../notecove-file';
import type { NotecoveConfig } from '../types';

describe('notecove-file', () => {
  let tempDir: string;
  let originalCwd: string;
  let originalExit: typeof process.exit;
  let exitCode: number | undefined;

  beforeEach(() => {
    // Create temporary directory for tests
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notecove-cli-test-'));
    // Resolve to real path (handles /var vs /private/var on macOS)
    tempDir = fs.realpathSync(tempDir);
    originalCwd = process.cwd();

    // Mock process.exit for getConfigOrFail tests
    originalExit = process.exit;
    exitCode = undefined;
    process.exit = ((code?: number) => {
      exitCode = code;
      throw new Error(`process.exit called with code ${code}`);
    }) as never;
  });

  afterEach(() => {
    // Restore original working directory
    process.chdir(originalCwd);

    // Clean up temp directory
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }

    // Restore process.exit
    process.exit = originalExit;
  });

  describe('writeNotecoveConfig', () => {
    it('should write config file to specified directory', () => {
      const config: NotecoveConfig = {
        profileId: 'test-profile',
        projectSlugPrefix: 'TEST',
        sharedSecret: 'secret123',
      };

      const configPath = writeNotecoveConfig(tempDir, config);

      expect(configPath).toBe(path.join(tempDir, '.notecove'));
      expect(fs.existsSync(configPath)).toBe(true);

      const content = fs.readFileSync(configPath, 'utf-8');
      const parsed = JSON.parse(content);
      expect(parsed).toEqual(config);
    });

    it('should write pretty-printed JSON', () => {
      const config: NotecoveConfig = {
        profileId: 'test-profile',
        projectSlugPrefix: 'TEST',
        sharedSecret: 'secret123',
      };

      const configPath = writeNotecoveConfig(tempDir, config);
      const content = fs.readFileSync(configPath, 'utf-8');

      // Should be pretty-printed (contains newlines)
      expect(content).toContain('\n');
      expect(content).toMatch(/"profileId":\s+"test-profile"/);
    });
  });

  describe('findNotecoveConfig', () => {
    it('should find config in current directory', () => {
      const config: NotecoveConfig = {
        profileId: 'test-profile',
        projectSlugPrefix: 'TEST',
        sharedSecret: 'secret123',
      };

      writeNotecoveConfig(tempDir, config);
      process.chdir(tempDir);

      const result = findNotecoveConfig();

      expect(result).not.toBeNull();
      expect(result?.config).toEqual(config);
      expect(result?.path).toBe(path.join(tempDir, '.notecove'));
    });

    it('should find config in parent directory', () => {
      const config: NotecoveConfig = {
        profileId: 'parent-profile',
        projectSlugPrefix: 'PARENT',
        sharedSecret: 'secret456',
      };

      // Write config to temp dir
      writeNotecoveConfig(tempDir, config);

      // Create subdirectory and change to it
      const subdir = path.join(tempDir, 'subdir');
      fs.mkdirSync(subdir);
      process.chdir(subdir);

      const result = findNotecoveConfig();

      expect(result).not.toBeNull();
      expect(result?.config).toEqual(config);
      expect(result?.path).toBe(path.join(tempDir, '.notecove'));
    });

    it('should find config in nested parent directories', () => {
      const config: NotecoveConfig = {
        profileId: 'nested-profile',
        projectSlugPrefix: 'NEST',
        sharedSecret: 'secret789',
      };

      // Write config to temp dir
      writeNotecoveConfig(tempDir, config);

      // Create nested subdirectories
      const nested = path.join(tempDir, 'a', 'b', 'c');
      fs.mkdirSync(nested, { recursive: true });
      process.chdir(nested);

      const result = findNotecoveConfig();

      expect(result).not.toBeNull();
      expect(result?.config).toEqual(config);
      expect(result?.path).toBe(path.join(tempDir, '.notecove'));
    });

    it('should return null when no config found', () => {
      process.chdir(tempDir);

      const result = findNotecoveConfig();

      expect(result).toBeNull();
    });

    it('should throw error on invalid JSON', () => {
      const configPath = path.join(tempDir, '.notecove');
      fs.writeFileSync(configPath, 'invalid json', 'utf-8');
      process.chdir(tempDir);

      expect(() => findNotecoveConfig()).toThrow(/Invalid .notecove/);
    });

    it('should check home directory as fallback', () => {
      const config: NotecoveConfig = {
        profileId: 'home-profile',
        projectSlugPrefix: 'HOME',
        sharedSecret: 'home-secret',
      };

      // Write config to a different temp dir (simulating home)
      let homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notecove-home-'));
      homeDir = fs.realpathSync(homeDir);
      writeNotecoveConfig(homeDir, config);

      // Mock os.homedir to return our temp dir
      const originalHomedir = os.homedir;
      (os as { homedir: () => string }).homedir = () => homeDir;

      try {
        // Change to a directory without config
        process.chdir(tempDir);

        const result = findNotecoveConfig();

        expect(result).not.toBeNull();
        expect(result?.config).toEqual(config);
        expect(result?.path).toBe(path.join(homeDir, '.notecove'));
      } finally {
        // Restore original homedir
        (os as { homedir: () => string }).homedir = originalHomedir;
        // Clean up home temp dir
        fs.rmSync(homeDir, { recursive: true, force: true });
      }
    });
  });

  describe('getConfigOrFail', () => {
    it('should return config when found', () => {
      const config: NotecoveConfig = {
        profileId: 'test-profile',
        projectSlugPrefix: 'TEST',
        sharedSecret: 'secret123',
      };

      writeNotecoveConfig(tempDir, config);
      process.chdir(tempDir);

      const result = getConfigOrFail();

      expect(result.config).toEqual(config);
      expect(result.path).toBe(path.join(tempDir, '.notecove'));
    });

    it('should exit with code 1 when config not found', () => {
      process.chdir(tempDir);

      expect(() => getConfigOrFail()).toThrow('process.exit called with code 1');
      expect(exitCode).toBe(1);
    });
  });
});
