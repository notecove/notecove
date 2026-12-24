import fs from 'fs';
import path from 'path';
import os from 'os';
import {
  findNotecoveConfig,
  writeNotecoveConfig,
  getConfigOrFail,
  setExplicitConfigPath,
  resetExplicitConfigPath,
} from '../notecove-file';
import type { NotecoveConfigFile } from '../types';
import { itUnixOnly, itWindowsOnly } from '../../__tests__/helpers/platform-it';

function makeConfigFile(overrides?: Partial<NotecoveConfigFile>): NotecoveConfigFile {
  return {
    version: 2,
    profileId: 'test-profile',
    scope: {
      projects: { mode: 'allowlist', allowedSlugs: ['TEST'] },
      storage: { mode: 'none' },
    },
    sharedSecret: 'secret123',
    ...overrides,
  };
}

describe('notecove-file', () => {
  let tempDir: string;
  let originalCwd: string;
  let originalExit: typeof process.exit;
  let originalHomedir: typeof os.homedir;
  let exitCode: number | undefined;

  beforeEach(() => {
    // Create temporary directory for tests
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notecove-cli-test-'));
    // Resolve to real path (handles /var vs /private/var on macOS)
    tempDir = fs.realpathSync(tempDir);
    originalCwd = process.cwd();

    // Mock os.homedir to prevent walk-up from finding real .notecove files
    // (e.g. /private/tmp/.notecove on macOS)
    originalHomedir = os.homedir;
    (os as { homedir: () => string }).homedir = () => tempDir;

    // Mock process.exit for getConfigOrFail tests
    originalExit = process.exit;
    exitCode = undefined;
    process.exit = (code?: number) => {
      exitCode = code;
      throw new Error(`process.exit called with code ${code}`);
    };
  });

  afterEach(() => {
    // Clear any explicit config path set during tests
    resetExplicitConfigPath();

    // Restore original working directory
    process.chdir(originalCwd);

    // Restore os.homedir
    (os as { homedir: () => string }).homedir = originalHomedir;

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
      const config = makeConfigFile();

      const configPath = writeNotecoveConfig(tempDir, config);

      expect(configPath).toBe(path.join(tempDir, '.notecove'));
      expect(fs.existsSync(configPath)).toBe(true);

      const content = fs.readFileSync(configPath, 'utf-8');
      const parsed = JSON.parse(content);
      expect(parsed).toEqual(config);
    });

    itUnixOnly('should write config file with owner-only permissions (0600)', () => {
      const config = makeConfigFile();

      const configPath = writeNotecoveConfig(tempDir, config);

      const stats = fs.statSync(configPath);
      const mode = stats.mode & 0o777;
      expect(mode).toBe(0o600);
    });

    // Windows ignores POSIX mode bits, so 0600 cannot be asserted there: the file is protected by
    // the ACL it inherits from its directory instead. Here we only check it is written intact.
    itWindowsOnly('should write the config file as a regular, readable file', () => {
      const config = makeConfigFile();

      const configPath = writeNotecoveConfig(tempDir, config);

      expect(fs.statSync(configPath).isFile()).toBe(true);
      expect(JSON.parse(fs.readFileSync(configPath, 'utf-8'))).toEqual(config);
    });

    it('should write pretty-printed JSON', () => {
      const config = makeConfigFile();

      const configPath = writeNotecoveConfig(tempDir, config);
      const content = fs.readFileSync(configPath, 'utf-8');

      // Should be pretty-printed (contains newlines)
      expect(content).toContain('\n');
      expect(content).toMatch(/"profileId":\s+"test-profile"/);
    });
  });

  describe('findNotecoveConfig', () => {
    it('should find config in current directory', () => {
      const config = makeConfigFile();

      writeNotecoveConfig(tempDir, config);
      process.chdir(tempDir);

      const result = findNotecoveConfig();

      expect(result).not.toBeNull();
      expect(result?.config.version).toBe(2);
      expect(result?.config.scope).toEqual(config.scope);
      expect(result?.config.projectSlugPrefix).toBe('TEST');
      expect(result?.path).toBe(path.join(tempDir, '.notecove'));
    });

    it('should derive projectSlugPrefix from scope', () => {
      const config = makeConfigFile({
        scope: {
          projects: { mode: 'allowlist', allowedSlugs: ['MYPROJ'] },
          storage: { mode: 'none' },
        },
      });

      writeNotecoveConfig(tempDir, config);
      process.chdir(tempDir);

      const result = findNotecoveConfig();
      expect(result?.config.projectSlugPrefix).toBe('MYPROJ');
    });

    it('should set empty projectSlugPrefix for all-projects mode', () => {
      const config = makeConfigFile({
        scope: {
          projects: { mode: 'all', allowedSlugs: [] },
          storage: { mode: 'none' },
        },
      });

      writeNotecoveConfig(tempDir, config);
      process.chdir(tempDir);

      const result = findNotecoveConfig();
      expect(result?.config.projectSlugPrefix).toBe('');
    });

    it('should find config in parent directory', () => {
      const config = makeConfigFile({
        profileId: 'parent-profile',
        scope: {
          projects: { mode: 'allowlist', allowedSlugs: ['PARENT'] },
          storage: { mode: 'none' },
        },
        sharedSecret: 'secret456',
      });

      // Write config to temp dir
      writeNotecoveConfig(tempDir, config);

      // Create subdirectory and change to it
      const subdir = path.join(tempDir, 'subdir');
      fs.mkdirSync(subdir);
      process.chdir(subdir);

      const result = findNotecoveConfig();

      expect(result).not.toBeNull();
      expect(result?.config.projectSlugPrefix).toBe('PARENT');
      expect(result?.path).toBe(path.join(tempDir, '.notecove'));
    });

    it('should find config in nested parent directories', () => {
      const config = makeConfigFile({
        profileId: 'nested-profile',
        scope: {
          projects: { mode: 'allowlist', allowedSlugs: ['NEST'] },
          storage: { mode: 'none' },
        },
        sharedSecret: 'secret789',
      });

      // Write config to temp dir
      writeNotecoveConfig(tempDir, config);

      // Create nested subdirectories
      const nested = path.join(tempDir, 'a', 'b', 'c');
      fs.mkdirSync(nested, { recursive: true });
      process.chdir(nested);

      const result = findNotecoveConfig();

      expect(result).not.toBeNull();
      expect(result?.config.projectSlugPrefix).toBe('NEST');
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
      const config = makeConfigFile({
        profileId: 'home-profile',
        scope: {
          projects: { mode: 'allowlist', allowedSlugs: ['HOME'] },
          storage: { mode: 'none' },
        },
        sharedSecret: 'home-secret',
      });

      // Write config to a different temp dir (simulating home)
      let homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notecove-home-'));
      homeDir = fs.realpathSync(homeDir);
      writeNotecoveConfig(homeDir, config);

      // Create a working directory INSIDE homeDir so walk-up stops at homeDir
      // (prevents finding stray .notecove files in parent directories like /tmp/)
      const workDir = path.join(homeDir, 'projects', 'myapp');
      fs.mkdirSync(workDir, { recursive: true });

      // Mock os.homedir to return our temp dir
      (os as { homedir: () => string }).homedir = () => homeDir;

      try {
        // Change to a directory without config (but under homeDir)
        process.chdir(workDir);

        const result = findNotecoveConfig();

        expect(result).not.toBeNull();
        expect(result?.config.projectSlugPrefix).toBe('HOME');
        expect(result?.path).toBe(path.join(homeDir, '.notecove'));
      } finally {
        // Clean up home temp dir
        // Windows cannot remove the current working directory
        process.chdir(originalCwd);
        fs.rmSync(homeDir, { recursive: true, force: true });
      }
    });

    it('should reject old v1 config format with clear error', () => {
      const oldConfig = {
        profileId: 'test-profile',
        projectSlugPrefix: 'TEST',
        sharedSecret: 'secret123',
      };

      const configPath = path.join(tempDir, '.notecove');
      fs.writeFileSync(configPath, JSON.stringify(oldConfig), 'utf-8');
      process.chdir(tempDir);

      expect(() => findNotecoveConfig()).toThrow(/no longer supported/);
      expect(() => findNotecoveConfig()).toThrow(/notecove init/);
    });

    it('should preserve storage scope with folder access', () => {
      const config = makeConfigFile({
        scope: {
          projects: { mode: 'allowlist', allowedSlugs: ['PROJ'] },
          storage: {
            mode: 'folder-scoped',
            allowedSdIds: ['sd-1'],
            folderAccess: {
              mode: 'allowlist',
              allowedFolderIds: ['f1', 'f2'],
              inheritSubfolders: true,
            },
          },
        },
      });

      writeNotecoveConfig(tempDir, config);
      process.chdir(tempDir);

      const result = findNotecoveConfig();
      expect(result?.config.scope.storage.mode).toBe('folder-scoped');
      expect(result?.config.scope.storage.folderAccess?.allowedFolderIds).toEqual(['f1', 'f2']);
    });

    describe('NOTECOVE_CONFIG_PATH env override', () => {
      let origEnv: string | undefined;

      beforeEach(() => {
        origEnv = process.env.NOTECOVE_CONFIG_PATH;
        delete process.env.NOTECOVE_CONFIG_PATH;
      });

      afterEach(() => {
        if (origEnv !== undefined) {
          process.env.NOTECOVE_CONFIG_PATH = origEnv;
        } else {
          delete process.env.NOTECOVE_CONFIG_PATH;
        }
      });

      it('loads config from NOTECOVE_CONFIG_PATH when set', () => {
        const config = makeConfigFile();
        const configPath = writeNotecoveConfig(tempDir, config);
        process.env.NOTECOVE_CONFIG_PATH = configPath;

        // Change to unrelated dir so walk-up would not find config
        const otherDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-other-'));
        process.chdir(otherDir);
        try {
          const result = findNotecoveConfig();
          expect(result?.path).toBe(configPath);
        } finally {
          // Windows cannot remove the current working directory
          process.chdir(originalCwd);
          fs.rmSync(otherDir, { recursive: true, force: true });
        }
      });

      it('trims trailing whitespace from NOTECOVE_CONFIG_PATH before using it as a file path', () => {
        const config = makeConfigFile();
        const configPath = writeNotecoveConfig(tempDir, config);
        // Simulate Claude Desktop passing the value with a trailing newline
        process.env.NOTECOVE_CONFIG_PATH = configPath + '\n';

        const otherDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-other-'));
        process.chdir(otherDir);
        try {
          const result = findNotecoveConfig();
          expect(result?.path).toBe(configPath);
        } finally {
          // Windows cannot remove the current working directory
          process.chdir(originalCwd);
          fs.rmSync(otherDir, { recursive: true, force: true });
        }
      });
    });
  });

  describe('getConfigOrFail', () => {
    it('should return config when found', () => {
      const config = makeConfigFile();

      writeNotecoveConfig(tempDir, config);
      process.chdir(tempDir);

      const result = getConfigOrFail();

      expect(result.config.projectSlugPrefix).toBe('TEST');
      expect(result.path).toBe(path.join(tempDir, '.notecove'));
    });

    it('should exit with code 1 when config not found', () => {
      process.chdir(tempDir);

      expect(() => getConfigOrFail()).toThrow('process.exit called with code 1');
      expect(exitCode).toBe(1);
    });
  });

  describe('setExplicitConfigPath / resetExplicitConfigPath', () => {
    let originalEnv: string | undefined;

    beforeEach(() => {
      originalEnv = process.env['NOTECOVE_CONFIG_PATH'];
      delete process.env['NOTECOVE_CONFIG_PATH'];
    });

    afterEach(() => {
      if (originalEnv !== undefined) {
        process.env['NOTECOVE_CONFIG_PATH'] = originalEnv;
      } else {
        delete process.env['NOTECOVE_CONFIG_PATH'];
      }
    });

    it('should read config from explicit path', () => {
      const config = makeConfigFile({ profileId: 'explicit-profile' });
      const configPath = path.join(tempDir, '.notecove');
      writeNotecoveConfig(tempDir, config);

      setExplicitConfigPath(configPath);
      const result = findNotecoveConfig();

      expect(result).not.toBeNull();
      expect(result?.config.profileId).toBe('explicit-profile');
      expect(result?.path).toBe(configPath);
    });

    it('should override CWD walk-up when explicit path is set', () => {
      // Write a config in CWD
      const cwdConfig = makeConfigFile({ profileId: 'cwd-profile' });
      writeNotecoveConfig(tempDir, cwdConfig);
      process.chdir(tempDir);

      // Write a different config in a separate dir and set it explicitly
      let otherDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notecove-other-'));
      otherDir = fs.realpathSync(otherDir);
      const explicitConfig = makeConfigFile({ profileId: 'explicit-profile' });
      const explicitPath = path.join(otherDir, '.notecove');
      writeNotecoveConfig(otherDir, explicitConfig);

      try {
        setExplicitConfigPath(explicitPath);
        const result = findNotecoveConfig();

        expect(result?.config.profileId).toBe('explicit-profile');
        expect(result?.path).toBe(explicitPath);
      } finally {
        // Windows cannot remove the current working directory
        process.chdir(originalCwd);
        fs.rmSync(otherDir, { recursive: true, force: true });
      }
    });

    it('should take priority over NOTECOVE_CONFIG_PATH env var', () => {
      // Write config at env var path
      const envConfig = makeConfigFile({ profileId: 'env-profile' });
      writeNotecoveConfig(tempDir, envConfig);
      process.env['NOTECOVE_CONFIG_PATH'] = path.join(tempDir, '.notecove');

      // Write a different config and set it explicitly
      let otherDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notecove-other-'));
      otherDir = fs.realpathSync(otherDir);
      const explicitConfig = makeConfigFile({ profileId: 'explicit-profile' });
      const explicitPath = path.join(otherDir, '.notecove');
      writeNotecoveConfig(otherDir, explicitConfig);

      try {
        setExplicitConfigPath(explicitPath);
        const result = findNotecoveConfig();

        expect(result?.config.profileId).toBe('explicit-profile');
      } finally {
        // Windows cannot remove the current working directory
        process.chdir(originalCwd);
        fs.rmSync(otherDir, { recursive: true, force: true });
      }
    });

    it('should throw when explicit path file does not exist', () => {
      setExplicitConfigPath(path.join(tempDir, 'nonexistent', '.notecove'));

      expect(() => findNotecoveConfig()).toThrow();
    });

    it('should throw on invalid JSON at explicit path', () => {
      const configPath = path.join(tempDir, '.notecove');
      fs.writeFileSync(configPath, 'not valid json', 'utf-8');

      setExplicitConfigPath(configPath);

      expect(() => findNotecoveConfig()).toThrow(/Invalid .notecove/);
    });

    it('should restore auto-discovery after resetExplicitConfigPath', () => {
      // Set explicit path pointing to nonexistent file
      setExplicitConfigPath(path.join(tempDir, 'does-not-exist', '.notecove'));
      resetExplicitConfigPath();

      // Auto-discovery should work normally now
      const config = makeConfigFile();
      writeNotecoveConfig(tempDir, config);
      process.chdir(tempDir);

      const result = findNotecoveConfig();
      expect(result).not.toBeNull();
      expect(result?.config.profileId).toBe('test-profile');
    });
  });
});
