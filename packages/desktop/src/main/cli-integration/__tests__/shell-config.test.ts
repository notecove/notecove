/**
 * Shell Config Generation Tests
 *
 * Tests for generating shell configuration snippets for CLI integration.
 */

import {
  generateBashZshConfig,
  generateFishConfig,
  generatePowerShellConfig,
  START_MARKER,
  END_MARKER,
  getCliPathForPlatform,
  getCliDirForPlatform,
  getElectronBinaryPathForPlatform,
} from '../shell-config';

describe('Shell Config Generation', () => {
  describe('markers', () => {
    it('defines start marker', () => {
      expect(START_MARKER).toBe('# >>> notecove cli >>>');
    });

    it('defines end marker', () => {
      expect(END_MARKER).toBe('# <<< notecove cli <<<');
    });
  });

  describe('getCliPathForPlatform', () => {
    it('returns macOS cli.cjs path for darwin', () => {
      const path = getCliPathForPlatform('darwin');
      expect(path).toBe('/Applications/NoteCove.app/Contents/Resources/cli/cli.cjs');
    });

    it('returns Linux cli.cjs path for linux', () => {
      const path = getCliPathForPlatform('linux');
      expect(path).toBe('/opt/NoteCove/resources/cli/cli.cjs');
    });

    it('returns Windows cli.cjs path for win32', () => {
      const path = getCliPathForPlatform('win32');
      expect(path).toContain('Programs\\NoteCove\\resources\\cli\\cli.cjs');
    });

    it('returns fallback path for unknown platform', () => {
      const path = getCliPathForPlatform('freebsd' as NodeJS.Platform);
      expect(path).toBeTruthy();
    });
  });

  describe('getCliDirForPlatform', () => {
    it('returns macOS cli directory for darwin', () => {
      const dir = getCliDirForPlatform('darwin');
      expect(dir).toBe('/Applications/NoteCove.app/Contents/Resources/cli');
    });

    it('returns Linux cli directory for linux', () => {
      const dir = getCliDirForPlatform('linux');
      expect(dir).toBe('/opt/NoteCove/resources/cli');
    });

    it('returns Windows cli directory for win32', () => {
      const dir = getCliDirForPlatform('win32');
      expect(dir).toContain('Programs\\NoteCove\\resources\\cli');
    });

    it('returns fallback path for unknown platform', () => {
      const dir = getCliDirForPlatform('freebsd' as NodeJS.Platform);
      expect(dir).toBeTruthy();
    });
  });

  describe('getElectronBinaryPathForPlatform', () => {
    it('returns macOS NoteCove binary path for darwin', () => {
      const path = getElectronBinaryPathForPlatform('darwin');
      expect(path).toBe('/Applications/NoteCove.app/Contents/MacOS/NoteCove');
    });

    it('returns Linux binary path for linux', () => {
      const path = getElectronBinaryPathForPlatform('linux');
      expect(path).toBeTruthy();
      expect(path).toContain('NoteCove');
    });

    it('returns Windows binary path for win32', () => {
      const path = getElectronBinaryPathForPlatform('win32');
      expect(path).toContain('NoteCove.exe');
    });

    it('returns fallback path for unknown platform', () => {
      const path = getElectronBinaryPathForPlatform('freebsd' as NodeJS.Platform);
      expect(path).toBeTruthy();
    });
  });

  describe('generateBashZshConfig', () => {
    it('includes start and end markers', () => {
      const config = generateBashZshConfig('/path/to/cli');
      expect(config).toContain(START_MARKER);
      expect(config).toContain(END_MARKER);
    });

    it('starts with start marker', () => {
      const config = generateBashZshConfig('/path/to/cli');
      expect(config.trim().startsWith(START_MARKER)).toBe(true);
    });

    it('ends with end marker', () => {
      const config = generateBashZshConfig('/path/to/cli');
      expect(config.trim().endsWith(END_MARKER)).toBe(true);
    });

    it('adds cliDir to PATH', () => {
      const config = generateBashZshConfig('/path/to/cli');
      expect(config).toContain('export PATH');
      expect(config).toContain('/path/to/cli');
    });

    it('does not define a shell function', () => {
      const config = generateBashZshConfig('/path/to/cli');
      expect(config).not.toContain('notecove()');
      expect(config).not.toContain('function notecove');
    });

    it('does not require node to be in PATH', () => {
      const config = generateBashZshConfig('/path/to/cli');
      expect(config).not.toContain('command -v node');
    });

    it('includes NoteCove website comment', () => {
      const config = generateBashZshConfig('/path/to/cli');
      expect(config).toContain('https://notecove.com');
    });
  });

  describe('generateFishConfig', () => {
    it('includes start and end markers', () => {
      const config = generateFishConfig('/path/to/cli');
      expect(config).toContain(START_MARKER);
      expect(config).toContain(END_MARKER);
    });

    it('starts with start marker', () => {
      const config = generateFishConfig('/path/to/cli');
      expect(config.trim().startsWith(START_MARKER)).toBe(true);
    });

    it('ends with end marker', () => {
      const config = generateFishConfig('/path/to/cli');
      expect(config.trim().endsWith(END_MARKER)).toBe(true);
    });

    it('uses fish_add_path with cliDir', () => {
      const config = generateFishConfig('/path/to/cli');
      expect(config).toContain('fish_add_path');
      expect(config).toContain('/path/to/cli');
    });

    it('does not define a fish function', () => {
      const config = generateFishConfig('/path/to/cli');
      expect(config).not.toContain('function notecove');
    });

    it('does not require node', () => {
      const config = generateFishConfig('/path/to/cli');
      expect(config).not.toContain('command -v node');
    });

    it('includes NoteCove website comment', () => {
      const config = generateFishConfig('/path/to/cli');
      expect(config).toContain('https://notecove.com');
    });
  });

  describe('generatePowerShellConfig', () => {
    it('generates valid PowerShell function', () => {
      const config = generatePowerShellConfig(
        'C:\\path\\to\\cli.cjs',
        'C:\\path\\to\\NoteCove.exe'
      );
      expect(config).toContain('function notecove');
      expect(config).toContain('C:\\path\\to\\cli.cjs');
    });

    it('includes start and end markers', () => {
      const config = generatePowerShellConfig(
        'C:\\path\\to\\cli.cjs',
        'C:\\path\\to\\NoteCove.exe'
      );
      expect(config).toContain(START_MARKER);
      expect(config).toContain(END_MARKER);
    });

    it('uses Electron binary with ELECTRON_RUN_AS_NODE', () => {
      const config = generatePowerShellConfig(
        'C:\\path\\to\\cli.cjs',
        'C:\\path\\to\\NoteCove.exe'
      );
      expect(config).toContain('ELECTRON_RUN_AS_NODE');
      expect(config).toContain('C:\\path\\to\\NoteCove.exe');
    });

    it('falls back to node if Electron binary not found', () => {
      const config = generatePowerShellConfig(
        'C:\\path\\to\\cli.cjs',
        'C:\\path\\to\\NoteCove.exe'
      );
      expect(config).toContain('node');
    });

    it('passes arguments using splatting', () => {
      const config = generatePowerShellConfig(
        'C:\\path\\to\\cli.cjs',
        'C:\\path\\to\\NoteCove.exe'
      );
      expect(config).toContain('@args');
    });

    it('uses Write-Error for errors', () => {
      const config = generatePowerShellConfig(
        'C:\\path\\to\\cli.cjs',
        'C:\\path\\to\\NoteCove.exe'
      );
      expect(config).toContain('Write-Error');
    });

    it('has matching braces', () => {
      const config = generatePowerShellConfig(
        'C:\\path\\to\\cli.cjs',
        'C:\\path\\to\\NoteCove.exe'
      );
      const openBraces = (config.match(/{/g) || []).length;
      const closeBraces = (config.match(/}/g) || []).length;
      expect(openBraces).toBe(closeBraces);
    });
  });
});
