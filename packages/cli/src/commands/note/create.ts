import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import fs from 'fs';
import type { NoteCache } from '@notecove/shared';
import { NOTE_CREATE_FORMAT } from '../../utils/json-format.js';

type ContentFormat = 'text' | 'markdown' | 'json';

interface CreateNoteOptions {
  folder?: string;
  sd?: string;
  content?: string;
  contentFile?: string;
  format?: string;
  json?: boolean;
}

export function createCreateCommand() {
  return new Command('create')
    .description('Create a new note (title is derived from first line of content)')
    .option('--folder <id>', 'Folder ID')
    .option(
      '--sd <id>',
      'Storage directory ID (required when multiple SDs exist and no --folder is given)'
    )
    .option('--content <text>', 'Note content')
    .option('--content-file <path>', 'Read content from file')
    .option('--format <format>', 'Content format: text, markdown, json', 'markdown')
    .option('--json', 'Output as JSON')
    .option('--json-format', 'Describe the --json output schema and exit')
    .action(async (options: CreateNoteOptions & { jsonFormat?: boolean }) => {
      if (options.jsonFormat) {
        console.log(NOTE_CREATE_FORMAT);
        return;
      }
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        let content: string | undefined = options.content;

        // Read content from file if specified
        if (options.contentFile) {
          if (content) {
            console.error(chalk.red('Error: Cannot specify both --content and --content-file'));
            process.exit(1);
          }
          try {
            content = fs.readFileSync(options.contentFile, 'utf-8');
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            console.error(chalk.red(`Failed to read file ${options.contentFile}:`), message);
            process.exit(1);
          }
        }

        const contentFormat = (options.format || 'markdown') as ContentFormat;

        const note = (await client.createNote({
          folderId: options.folder || null,
          sdId: options.sd,
          content,
          contentFormat,
        })) as NoteCache;

        if (options.json) {
          console.log(JSON.stringify(note, null, 2));
          return;
        }

        console.log(chalk.green('✓ Note created successfully'));
        console.log(chalk.dim(`ID: ${note.id}`));
        console.log(chalk.bold(note.title));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to create note:'), message);
        process.exit(1);
      }
    });
}

export const createCommand = createCreateCommand();
