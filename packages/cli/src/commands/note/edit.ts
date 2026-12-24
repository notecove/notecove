import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { readContentFromPath } from '../../utils/content-source.js';
import { ApiError } from '../../client/api-client.js';
import chalk from 'chalk';
import { diffSourceCommand, diffSourceRequirement, type NoteCache } from '@notecove/shared';
import { NoteCacheSchema } from '@notecove/shared/schemas';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';

type ContentFormat = 'text' | 'markdown' | 'json';

interface EditNoteOptions {
  title?: string;
  folder?: string;
  content?: string;
  contentFile?: string;
  append?: string;
  appendFile?: string;
  diff?: string;
  diffFile?: string;
  format?: string;
  replace?: boolean;
  allowPlaintext?: boolean;
  json?: boolean;
  jsonSchema?: boolean;
}

export function createEditCommand() {
  return jsonSchemaOption(new Command('edit'))
    .description('Edit a note')
    .argument('<id>', 'Note ID (full or prefix)')
    .option('--title <title>', 'New title')
    .option('--folder <id>', 'Move to folder (use empty string for root)')
    .option(
      '--content <text>',
      'New content (merged via diff, preserving comment anchors; use --replace to overwrite outright)'
    )
    .option(
      '--content-file <path>',
      'New content from file (merged via diff, preserving comment anchors; use --replace to overwrite outright)'
    )
    .option('--append <text>', 'Append content')
    .option('--append-file <path>', 'Append content from file')
    .option(
      '--diff <content>',
      `Apply a unified diff patch to the note inline (${diffSourceRequirement()})`
    )
    .option(
      '--diff-file <path>',
      `Apply a unified diff patch to the note from a file (${diffSourceRequirement()})`
    )
    .option(
      '--format <format>',
      'Content format: text, markdown, json (ignored with --diff-file)',
      'markdown'
    )
    .option(
      '--replace',
      'Force full content replacement instead of surgical diff (useful when you want to discard all comment anchors)'
    )
    .option(
      '--allow-plaintext',
      'Allow moving a note from an encrypted storage directory into an unencrypted one'
    )
    .option('--json', 'Output as JSON')
    .action(async (id: string, options: EditNoteOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(NoteCacheSchema);
        return;
      }
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        // Validate mutually exclusive options
        const contentSources = [
          options.content,
          options.contentFile,
          options.append,
          options.appendFile,
          options.diff,
          options.diffFile,
        ].filter(Boolean).length;

        if (contentSources > 1) {
          console.error(
            chalk.red(
              'Error: Can only specify one of --content, --content-file, --append, --append-file, --diff, or --diff-file'
            )
          );
          process.exit(1);
        }

        let content: string | undefined;
        let appendContent: string | undefined;
        let diffContent: string | undefined;

        // Read content from file (or stdin when path is '-') if specified
        if (options.contentFile) {
          try {
            content = await readContentFromPath(options.contentFile);
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            console.error(chalk.red(`Failed to read file ${options.contentFile}:`), message);
            process.exit(1);
          }
        } else if (options.content) {
          content = options.content;
        }

        // Read append content from file (or stdin when path is '-') if specified
        if (options.appendFile) {
          try {
            appendContent = await readContentFromPath(options.appendFile);
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            console.error(chalk.red(`Failed to read file ${options.appendFile}:`), message);
            process.exit(1);
          }
        } else if (options.append) {
          appendContent = options.append;
        }

        // Use inline diff content if specified
        if (options.diff) {
          diffContent = options.diff;
        }

        // Read diff content from file (or stdin when path is '-') if specified
        if (options.diffFile) {
          try {
            diffContent = await readContentFromPath(options.diffFile);
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            console.error(chalk.red(`Failed to read file ${options.diffFile}:`), message);
            process.exit(1);
          }
        }

        const contentFormat = (options.format || 'markdown') as ContentFormat;

        // Handle folder: empty string means null (root folder), undefined means don't change
        let folderId: string | null | undefined = undefined;
        if (options.folder !== undefined) {
          folderId = options.folder === '' ? null : options.folder;
        }

        const note = (await client.updateNote(id, {
          title: options.title,
          folderId,
          content,
          appendContent,
          diffContent,
          contentFormat,
          replace: options.replace,
          confirmPlaintext: options.allowPlaintext,
        })) as NoteCache;

        const isCrossSDMove = note.id !== id;

        if (isCrossSDMove) {
          console.error(
            chalk.yellow(`Note moved to different storage directory (new ID: ${note.id})`)
          );
        }

        if (options.json) {
          printJson(NoteCacheSchema, note);
          return;
        }

        console.log(chalk.green('✓ Note updated successfully'));
        console.log(chalk.dim(`ID: ${note.id}`));
        console.log(chalk.bold(note.title));
      } catch (err) {
        if (err instanceof ApiError) {
          console.error(chalk.red('Failed to edit note:'), err.message);
          if (err.context) {
            console.error(chalk.dim('\nNote content around the mismatch:'));
            console.error(chalk.dim(err.context));
          }
          if (err.message.includes('Confirmation is required')) {
            console.error(chalk.dim(`\nHint: pass --allow-plaintext to confirm.`));
          }
          if (err.message.startsWith('Failed to apply diff')) {
            console.error(chalk.dim(`\nHint: re-fetch the note with: ${diffSourceCommand(id)}`));
          }
        } else {
          const message = err instanceof Error ? err.message : String(err);
          console.error(chalk.red('Failed to edit note:'), message);
        }
        process.exit(1);
      }
    });
}

export const editCommand = createEditCommand();
