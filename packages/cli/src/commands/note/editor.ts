import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { spawn } from 'child_process';

interface EditorOptions {
  wait?: boolean;
  format?: 'text' | 'markdown' | 'json';
}

/**
 * Factory function to create the editor command.
 * Using factory pattern to avoid Commander.js state persistence issues.
 */
export function createEditorCommand(): Command {
  return new Command('editor')
    .description('Open note in external editor')
    .argument('<note-id>', 'Note ID to edit')
    .option('--wait', 'Wait for non-blocking editors (e.g., VS Code)', false)
    .option('--format <format>', 'Content format (text|markdown|json)', 'markdown')
    .action(async (noteId: string, options: EditorOptions) => {
      try {
        const { config } = getConfigOrFail();
        const client = await getClient(config);

        const format = options.format || 'markdown';

        // Fetch note content
        const note = (await client.getNote(noteId, format)) as {
          id: string;
          title: string;
          content: string;
        };

        // Get editor from environment or use platform-specific default
        const editor = getEditor();
        console.log(chalk.dim(`Using editor: ${editor}`));

        // Determine file extension based on format
        const fileExtension = format === 'json' ? 'json' : format === 'text' ? 'txt' : 'md';

        // Create temp file with note content
        const tempDir = os.tmpdir();
        const tempFile = path.join(tempDir, `notecove-${noteId}.${fileExtension}`);
        await fs.writeFile(tempFile, note.content || '', 'utf8');

        // Get original content hash for change detection
        const originalContent = note.content || '';

        try {
          // Open editor and wait for it to close
          await openEditor(editor, tempFile, options.wait ?? false);

          // Read modified content
          const modifiedContent = await fs.readFile(tempFile, 'utf8');

          // Check if content changed
          if (modifiedContent === originalContent) {
            console.log(chalk.yellow('No changes detected'));
            return;
          }

          // Update note via API
          await client.updateNote(noteId, {
            content: modifiedContent,
            contentFormat: format,
          });

          console.log(chalk.green(`✓ Note updated successfully`));
        } finally {
          // Clean up temp file
          try {
            await fs.unlink(tempFile);
          } catch {
            // Ignore cleanup errors
          }
        }
      } catch (error) {
        if (error instanceof Error) {
          console.error(chalk.red(`Error: ${error.message}`));
        } else {
          console.error(chalk.red('An unknown error occurred'));
        }
        process.exit(1);
      }
    });
}

/**
 * Get editor from environment or use platform-specific default.
 */
function getEditor(): string {
  // Check EDITOR environment variable first
  if (process.env.EDITOR) {
    return process.env.EDITOR;
  }

  // Platform-specific defaults
  switch (process.platform) {
    case 'win32':
      return 'notepad';
    case 'darwin':
    case 'linux':
      // Try vim first, fall back to nano
      return 'vim';
    default:
      return 'vi';
  }
}

/**
 * Open editor and wait for it to close.
 */
function openEditor(editor: string, filePath: string, waitFlag: boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    // Parse editor command (might include flags)
    const parts = editor.split(' ');
    const command = parts[0];
    const args = [...parts.slice(1), filePath];

    // Add --wait flag for certain editors if requested
    if (waitFlag && isNonBlockingEditor(command)) {
      args.unshift('--wait');
    }

    const editorProcess = spawn(command, args, {
      stdio: 'inherit',
      shell: true,
    });

    editorProcess.on('exit', (code) => {
      if (code === 0 || code === null) {
        resolve();
      } else {
        reject(new Error(`Editor exited with code ${code}`));
      }
    });

    editorProcess.on('error', (err) => {
      reject(new Error(`Failed to start editor: ${err.message}`));
    });
  });
}

/**
 * Check if editor is known to be non-blocking (opens in background).
 */
function isNonBlockingEditor(command: string): boolean {
  const nonBlocking = ['code', 'subl', 'atom'];
  return nonBlocking.some((nb) => command.includes(nb));
}

export const editorCommand = createEditorCommand();
