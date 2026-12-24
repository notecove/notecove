/**
 * Shell Detection Tests
 *
 * Tests for detecting available shells and their config file paths.
 * Following TDD - these tests are written before the implementation.
 */

import { homedir } from 'os';
import { join } from 'path';
import { ShellType, ShellInfo, getShellConfigPath, getAvailableShells } from '../shell-detection';

describe('Shell Detection', () => {
  describe('ShellType', () => {
    it('defines bash shell type', () => {
      expect(ShellType.Bash).toBe('bash');
    });

    it('defines zsh shell type', () => {
      expect(ShellType.Zsh).toBe('zsh');
    });

    it('defines fish shell type', () => {
      expect(ShellType.Fish).toBe('fish');
    });

    it('defines powershell shell type', () => {
      expect(ShellType.PowerShell).toBe('powershell');
    });
  });

  describe('getShellConfigPath', () => {
    const home = homedir();

    describe('on macOS/Linux', () => {
      it('returns .bashrc for bash', () => {
        const path = getShellConfigPath(ShellType.Bash, 'darwin');
        expect(path).toBe(join(home, '.bashrc'));
      });

      it('returns .zshrc for zsh', () => {
        const path = getShellConfigPath(ShellType.Zsh, 'darwin');
        expect(path).toBe(join(home, '.zshrc'));
      });

      it('returns fish config.fish for fish', () => {
        const path = getShellConfigPath(ShellType.Fish, 'darwin');
        expect(path).toBe(join(home, '.config', 'fish', 'config.fish'));
      });

      it('returns null for powershell on macOS', () => {
        // PowerShell on macOS exists but we don't support it for now
        const path = getShellConfigPath(ShellType.PowerShell, 'darwin');
        expect(path).toBeNull();
      });
    });

    describe('on Windows', () => {
      it('returns null for bash on Windows', () => {
        const path = getShellConfigPath(ShellType.Bash, 'win32');
        expect(path).toBeNull();
      });

      it('returns null for zsh on Windows', () => {
        const path = getShellConfigPath(ShellType.Zsh, 'win32');
        expect(path).toBeNull();
      });

      it('returns null for fish on Windows', () => {
        const path = getShellConfigPath(ShellType.Fish, 'win32');
        expect(path).toBeNull();
      });

      it('returns PowerShell profile path for powershell', () => {
        const path = getShellConfigPath(ShellType.PowerShell, 'win32');
        expect(path).not.toBeNull();
        expect(path).toContain('WindowsPowerShell');
        expect(path).toContain('profile.ps1');
      });
    });

    describe('on Linux', () => {
      it('returns .bashrc for bash', () => {
        const path = getShellConfigPath(ShellType.Bash, 'linux');
        expect(path).toBe(join(home, '.bashrc'));
      });

      it('returns .zshrc for zsh', () => {
        const path = getShellConfigPath(ShellType.Zsh, 'linux');
        expect(path).toBe(join(home, '.zshrc'));
      });

      it('returns fish config.fish for fish', () => {
        const path = getShellConfigPath(ShellType.Fish, 'linux');
        expect(path).toBe(join(home, '.config', 'fish', 'config.fish'));
      });
    });
  });

  describe('getAvailableShells', () => {
    it('returns an array of ShellInfo objects', async () => {
      const shells = await getAvailableShells();
      expect(Array.isArray(shells)).toBe(true);
    });

    it('each shell has required properties', async () => {
      const shells = await getAvailableShells();
      for (const shell of shells) {
        expect(shell).toHaveProperty('type');
        expect(shell).toHaveProperty('configPath');
        expect(shell).toHaveProperty('installed');
        expect(shell).toHaveProperty('available');
      }
    });

    it('filters to available shells on current platform', async () => {
      const shells = await getAvailableShells();
      // On macOS/Linux, should have at least bash or zsh
      // On Windows, should have PowerShell
      if (process.platform === 'win32') {
        const hasPS = shells.some((s) => s.type === ShellType.PowerShell);
        expect(hasPS).toBe(true);
      } else {
        const hasBashOrZsh = shells.some(
          (s) => s.type === ShellType.Bash || s.type === ShellType.Zsh
        );
        expect(hasBashOrZsh).toBe(true);
      }
    });

    it('marks shells as available only if config path exists', async () => {
      const shells = await getAvailableShells();
      for (const shell of shells) {
        if (shell.available) {
          expect(shell.configPath).not.toBeNull();
        }
      }
    });
  });

  describe('ShellInfo interface', () => {
    it('allows type checking ShellInfo objects', () => {
      const info: ShellInfo = {
        type: ShellType.Bash,
        configPath: '/home/user/.bashrc',
        installed: false,
        available: true,
      };
      expect(info.type).toBe(ShellType.Bash);
      expect(info.configPath).toBe('/home/user/.bashrc');
      expect(info.installed).toBe(false);
      expect(info.available).toBe(true);
    });
  });
});
