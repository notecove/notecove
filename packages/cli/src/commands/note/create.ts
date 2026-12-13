import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { readContentFromPath } from '../../utils/content-source.js';
import chalk from 'chalk';
import type { NoteCache } from '@notecove/shared';
import { NoteCacheSchema } from '@notecove/shared/schemas';
import { NOTE_CREATE_FORMAT } from '../../utils/json-format.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';

type ContentFormat = 'text' | 'markdown' | 'json';

interface CreateNoteOptions {
  title?: string;
  folder?: string;
  sd?: string;
  content?: string;
  contentFile?: string;
  format?: string;
  json?: boolean;
}

export function createCreateCommand() {
  return jsonSchemaOption(new Command('create'))
    .description(
      'Create a new note (title defaults to the first line of content; use --title to override)'
    )
    .option('--title <title>', 'Note title (overrides the title derived from content)')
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
    .action(async (options: CreateNoteOptions & { jsonFormat?: boolean; jsonSchema?: boolean }) => {
      if (options.jsonFormat) {
        console.log(NOTE_CREATE_FORMAT);
        return;
      }
      if (options.jsonSchema) {
        printJsonSchema(NoteCacheSchema);
        return;
      }
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        let content: string | undefined = options.content;

        // Read content from file (or stdin when path is '-') if specified
        if (options.contentFile) {
          if (content) {
            console.error(chalk.red('Error: Cannot specify both --content and --content-file'));
            process.exit(1);
          }
          try {
            content = await readContentFromPath(options.contentFile);
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            console.error(chalk.red(`Failed to read file ${options.contentFile}:`), message);
            process.exit(1);
          }
        }

        const contentFormat = (options.format || 'markdown') as ContentFormat;

        if (options.folder && options.sd) {
          const folderResult = await client.getFolder(options.folder);
          const folderSdId = folderResult.folder.sdId;
          if (options.sd !== folderSdId) {
            console.error(
              chalk.red(
                `--sd ${chalk.bold(options.sd)} does not match the folder's storage directory ${chalk.bold(folderSdId)}`
              )
            );
            process.exit(1);
          }
        }

        const note = (await client.createNote({
          folderId: options.folder || null,
          sdId: options.sd,
          content,
          contentFormat,
          title: options.title,
        })) as NoteCache;

        if (options.json) {
          printJson(NoteCacheSchema, note);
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
