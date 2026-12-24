/**
 * Shell Config Modifier Tests
 *
 * Tests for installing/uninstalling CLI config in shell files.
 * Following TDD - these tests are written before the implementation.
 */

import { mkdtemp, rm, writeFile, readFile } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  installCliConfig,
  uninstallCliConfig,
  isCliInstalled,
  InstallResult,
} from '../shell-modifier';
import { START_MARKER, END_MARKER } from '../shell-config';

describe('Shell Config Modifier', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'notecove-test-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  describe('isCliInstalled', () => {
    it('returns false for non-existent file', async () => {
      const result = await isCliInstalled(join(tempDir, 'nonexistent'));
      expect(result).toBe(false);
    });

    it('returns false for empty file', async () => {
      const configPath = join(tempDir, '.bashrc');
      await writeFile(configPath, '');
      const result = await isCliInstalled(configPath);
      expect(result).toBe(false);
    });

    it('returns false for file without markers', async () => {
      const configPath = join(tempDir, '.bashrc');
      await writeFile(configPath, 'export PATH="/usr/bin:$PATH"\nalias ll="ls -la"\n');
      const result = await isCliInstalled(configPath);
      expect(result).toBe(false);
    });

    it('returns false for file with only start marker', async () => {
      const configPath = join(tempDir, '.bashrc');
      await writeFile(configPath, `some content\n${START_MARKER}\nmore content`);
      const result = await isCliInstalled(configPath);
      expect(result).toBe(false);
    });

    it('returns false for file with only end marker', async () => {
      const configPath = join(tempDir, '.bashrc');
      await writeFile(configPath, `some content\n${END_MARKER}\nmore content`);
      const result = await isCliInstalled(configPath);
      expect(result).toBe(false);
    });

    it('returns true for file with both markers', async () => {
      const configPath = join(tempDir, '.bashrc');
      await writeFile(
        configPath,
        `some content\n${START_MARKER}\nnotecove function\n${END_MARKER}\nmore content`
      );
      const result = await isCliInstalled(configPath);
      expect(result).toBe(true);
    });
  });

  describe('installCliConfig', () => {
    it('creates config file if it does not exist', async () => {
      const configPath = join(tempDir, '.bashrc');
      const config = `${START_MARKER}\nnotecove() { echo "test"; }\n${END_MARKER}`;

      const result = await installCliConfig(configPath, config);

      expect(result.success).toBe(true);
      const content = await readFile(configPath, 'utf-8');
      expect(content).toContain(START_MARKER);
      expect(content).toContain(END_MARKER);
    });

    it('appends to existing config file', async () => {
      const configPath = join(tempDir, '.bashrc');
      const existingContent = 'export PATH="/usr/bin:$PATH"\n';
      await writeFile(configPath, existingContent);

      const config = `${START_MARKER}\nnotecove() { echo "test"; }\n${END_MARKER}`;
      const result = await installCliConfig(configPath, config);

      expect(result.success).toBe(true);
      const content = await readFile(configPath, 'utf-8');
      expect(content).toContain(existingContent);
      expect(content).toContain(START_MARKER);
    });

    it('creates backup before modifying existing file', async () => {
      const configPath = join(tempDir, '.bashrc');
      const existingContent = 'export PATH="/usr/bin:$PATH"\n';
      await writeFile(configPath, existingContent);

      const config = `${START_MARKER}\nnotecove() { echo "test"; }\n${END_MARKER}`;
      const result = await installCliConfig(configPath, config);

      expect(result.success).toBe(true);
      expect(result.backupPath).toBeDefined();
      const backupContent = await readFile(result.backupPath!, 'utf-8');
      expect(backupContent).toBe(existingContent);
    });

    it('is idempotent - does not duplicate if already installed', async () => {
      const configPath = join(tempDir, '.bashrc');
      const config = `${START_MARKER}\nnotecove() { echo "test"; }\n${END_MARKER}`;

      // Install twice
      await installCliConfig(configPath, config);
      const result = await installCliConfig(configPath, config);

      expect(result.success).toBe(true);
      expect(result.alreadyInstalled).toBe(true);

      const content = await readFile(configPath, 'utf-8');
      // Should only have one occurrence of START_MARKER
      const matches = content.match(
        new RegExp(START_MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')
      );
      expect(matches?.length).toBe(1);
    });

    it('creates parent directory if needed', async () => {
      const configPath = join(tempDir, 'subdir', '.config', 'fish', 'config.fish');
      const config = `${START_MARKER}\nfunction notecove; end\n${END_MARKER}`;

      const result = await installCliConfig(configPath, config);

      expect(result.success).toBe(true);
      const content = await readFile(configPath, 'utf-8');
      expect(content).toContain(START_MARKER);
    });

    it('returns error for permission issues', async () => {
      // Skip on Windows where permission simulation is different
      if (process.platform === 'win32') {
        return;
      }

      const configPath = '/root/.bashrc'; // Typically not writable
      const config = `${START_MARKER}\nnotecove() { echo "test"; }\n${END_MARKER}`;

      const result = await installCliConfig(configPath, config);

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });
  });

  describe('uninstallCliConfig', () => {
    it('removes CLI config from file', async () => {
      const configPath = join(tempDir, '.bashrc');
      const existingContent = 'export PATH="/usr/bin:$PATH"\n';
      const cliConfig = `${START_MARKER}\nnotecove() { echo "test"; }\n${END_MARKER}`;
      await writeFile(configPath, existingContent + '\n' + cliConfig + '\nmore content\n');

      const result = await uninstallCliConfig(configPath);

      expect(result.success).toBe(true);
      const content = await readFile(configPath, 'utf-8');
      expect(content).not.toContain(START_MARKER);
      expect(content).not.toContain(END_MARKER);
      expect(content).toContain('export PATH');
      expect(content).toContain('more content');
    });

    it('preserves content before and after CLI config', async () => {
      const configPath = join(tempDir, '.bashrc');
      const before = '# Before content\nexport FOO="bar"\n';
      const cliConfig = `${START_MARKER}\nnotecove() { echo "test"; }\n${END_MARKER}`;
      const after = '\n# After content\nexport BAZ="qux"\n';
      await writeFile(configPath, before + cliConfig + after);

      await uninstallCliConfig(configPath);

      const content = await readFile(configPath, 'utf-8');
      expect(content).toContain('# Before content');
      expect(content).toContain('export FOO="bar"');
      expect(content).toContain('# After content');
      expect(content).toContain('export BAZ="qux"');
    });

    it('creates backup before uninstalling', async () => {
      const configPath = join(tempDir, '.bashrc');
      const originalContent = `export PATH="/usr/bin:$PATH"\n${START_MARKER}\nnotecove\n${END_MARKER}\n`;
      await writeFile(configPath, originalContent);

      const result = await uninstallCliConfig(configPath);

      expect(result.success).toBe(true);
      expect(result.backupPath).toBeDefined();
      const backupContent = await readFile(result.backupPath!, 'utf-8');
      expect(backupContent).toBe(originalContent);
    });

    it('returns success if CLI not installed', async () => {
      const configPath = join(tempDir, '.bashrc');
      await writeFile(configPath, 'export PATH="/usr/bin:$PATH"\n');

      const result = await uninstallCliConfig(configPath);

      expect(result.success).toBe(true);
      expect(result.wasInstalled).toBe(false);
    });

    it('returns success if file does not exist', async () => {
      const configPath = join(tempDir, 'nonexistent');

      const result = await uninstallCliConfig(configPath);

      expect(result.success).toBe(true);
      expect(result.wasInstalled).toBe(false);
    });

    it('handles multiline CLI config', async () => {
      const configPath = join(tempDir, '.bashrc');
      const cliConfig = `${START_MARKER}
# NoteCove CLI - https://notecove.com
notecove() {
  local cli_path="/path/to/cli"
  if [[ -x "$cli_path" ]]; then
    "$cli_path" "$@"
  fi
}
${END_MARKER}`;
      await writeFile(configPath, 'before\n' + cliConfig + '\nafter');

      const result = await uninstallCliConfig(configPath);

      expect(result.success).toBe(true);
      const content = await readFile(configPath, 'utf-8');
      expect(content).not.toContain('notecove()');
      expect(content).not.toContain(START_MARKER);
      expect(content).toContain('before');
      expect(content).toContain('after');
    });
  });

  describe('InstallResult interface', () => {
    it('has correct shape for success', () => {
      const result: InstallResult = {
        success: true,
        backupPath: '/path/to/backup',
        alreadyInstalled: false,
      };
      expect(result.success).toBe(true);
    });

    it('has correct shape for error', () => {
      const result: InstallResult = {
        success: false,
        error: 'Permission denied',
      };
      expect(result.success).toBe(false);
      expect(result.error).toBe('Permission denied');
    });
  });
});
