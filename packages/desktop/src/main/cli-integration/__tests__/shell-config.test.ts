/**
 * Shell Config Generation Tests
 *
 * Tests for generating shell configuration snippets for CLI integration.
 * Following TDD - these tests are written before the implementation.
 */

import {
  generateBashZshConfig,
  generateFishConfig,
  generatePowerShellConfig,
  START_MARKER,
  END_MARKER,
  getCliPathForPlatform,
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
    it('returns macOS path for darwin', () => {
      const path = getCliPathForPlatform('darwin');
      expect(path).toBe('/Applications/NoteCove.app/Contents/Resources/cli/cli.cjs');
    });

    it('returns Linux path for linux', () => {
      const path = getCliPathForPlatform('linux');
      expect(path).toBe('/opt/NoteCove/resources/cli/cli.cjs');
    });

    it('returns Windows path for win32', () => {
      const path = getCliPathForPlatform('win32');
      expect(path).toContain('Programs\\NoteCove\\resources\\cli\\cli.cjs');
    });

    it('returns fallback path for unknown platform', () => {
      const path = getCliPathForPlatform('freebsd' as NodeJS.Platform);
      expect(path).toBeTruthy();
    });
  });

  describe('generateBashZshConfig', () => {
    it('generates valid bash/zsh function', () => {
      const config = generateBashZshConfig('/path/to/cli');
      expect(config).toContain('notecove()');
      expect(config).toContain('/path/to/cli');
    });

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

    it('includes Node.js check', () => {
      const config = generateBashZshConfig('/path/to/cli');
      expect(config).toContain('command -v node');
      expect(config).toContain('Node.js');
    });

    it('includes CLI path existence check', () => {
      const config = generateBashZshConfig('/path/to/cli');
      expect(config).toContain('-f');
      expect(config).toContain('NoteCove CLI not found');
    });

    it('passes arguments through', () => {
      const config = generateBashZshConfig('/path/to/cli');
      expect(config).toContain('"$@"');
    });

    it('uses node to run the CLI', () => {
      const config = generateBashZshConfig('/path/to/cli');
      expect(config).toContain('node');
    });

    it('includes NoteCove website comment', () => {
      const config = generateBashZshConfig('/path/to/cli');
      expect(config).toContain('https://notecove.com');
    });
  });

  describe('generateFishConfig', () => {
    it('generates valid fish function', () => {
      const config = generateFishConfig('/path/to/cli');
      expect(config).toContain('function notecove');
      expect(config).toContain('/path/to/cli');
    });

    it('includes start and end markers', () => {
      const config = generateFishConfig('/path/to/cli');
      expect(config).toContain(START_MARKER);
      expect(config).toContain(END_MARKER);
    });

    it('includes Node.js check', () => {
      const config = generateFishConfig('/path/to/cli');
      expect(config).toContain('command -v node');
      expect(config).toContain('Node.js');
    });

    it('uses fish syntax for variable', () => {
      const config = generateFishConfig('/path/to/cli');
      expect(config).toContain('set -l cli_path');
    });

    it('uses fish syntax for arguments', () => {
      const config = generateFishConfig('/path/to/cli');
      expect(config).toContain('$argv');
    });

    it('ends function with end keyword', () => {
      const config = generateFishConfig('/path/to/cli');
      expect(config).toMatch(/^end$/m);
    });
  });

  describe('generatePowerShellConfig', () => {
    it('generates valid PowerShell function', () => {
      const config = generatePowerShellConfig('C:\\path\\to\\cli');
      expect(config).toContain('function notecove');
      expect(config).toContain('C:\\path\\to\\cli');
    });

    it('includes start and end markers', () => {
      const config = generatePowerShellConfig('C:\\path\\to\\cli');
      expect(config).toContain(START_MARKER);
      expect(config).toContain(END_MARKER);
    });

    it('includes Node.js check', () => {
      const config = generatePowerShellConfig('C:\\path\\to\\cli');
      expect(config).toContain('Get-Command node');
      expect(config).toContain('Node.js');
    });

    it('uses PowerShell syntax for path test', () => {
      const config = generatePowerShellConfig('C:\\path\\to\\cli');
      expect(config).toContain('Test-Path');
    });

    it('passes arguments using splatting', () => {
      const config = generatePowerShellConfig('C:\\path\\to\\cli');
      expect(config).toContain('@args');
    });

    it('uses Write-Error for errors', () => {
      const config = generatePowerShellConfig('C:\\path\\to\\cli');
      expect(config).toContain('Write-Error');
    });
  });

  describe('config validity', () => {
    it('bash config has matching braces', () => {
      const config = generateBashZshConfig('/path/to/cli');
      const openBraces = (config.match(/{/g) || []).length;
      const closeBraces = (config.match(/}/g) || []).length;
      expect(openBraces).toBe(closeBraces);
    });

    it('fish config has matching function/end', () => {
      const config = generateFishConfig('/path/to/cli');
      const functions = (config.match(/^function /gm) || []).length;
      const ends = (config.match(/^end$/gm) || []).length;
      expect(functions).toBe(ends);
    });

    it('powershell config has matching braces', () => {
      const config = generatePowerShellConfig('C:\\path\\to\\cli');
      const openBraces = (config.match(/{/g) || []).length;
      const closeBraces = (config.match(/}/g) || []).length;
      expect(openBraces).toBe(closeBraces);
    });
  });
});
