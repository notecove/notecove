import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import type { NoteCache } from '@notecove/shared';
import { NOTE_SHOW_FORMAT } from '../../utils/json-format.js';

type ContentFormat = 'text' | 'markdown' | 'json' | 'markdown-with-comments';

interface ShowNoteOptions {
  json?: boolean;
  format?: string;
  jsonFormat?: boolean;
}

export const showCommand = new Command('show')
  .description('Show note details')
  .argument('[id]', 'Note ID (full or prefix)')
  .option('--json', 'Output as JSON')
  .option('--json-format', 'Describe the --json output schema and exit')
  .option(
    '--format <format>',
    'Content format: text (plain), markdown (with formatting), json (raw structure), markdown-with-comments (markdown + comment threads in one call)',
    'markdown'
  )
  .action(async (id: string | undefined, options: ShowNoteOptions) => {
    if (options.jsonFormat) {
      console.log(NOTE_SHOW_FORMAT);
      return;
    }
    if (!id) {
      console.error("error: missing required argument 'id'");
      process.exit(1);
    }
    // When --json, always request json format to get contentJson (like task show does)
    const contentFormat = options.json ? 'json' : ((options.format || 'markdown') as ContentFormat);
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const note = (await client.getNote(id, contentFormat)) as NoteCache & {
        content?: string;
        contentJson?: unknown;
      };

      if (options.json) {
        // Strip redundant content field when contentJson is present
        if (note.contentJson !== undefined) {
          delete note.content;
        }
        console.log(JSON.stringify(note, null, 2));
        return;
      }

      // text format: output only the raw content, no metadata headers
      if (contentFormat === 'text') {
        if (note.content) {
          console.log(note.content);
        }
        return;
      }

      console.log(chalk.bold(`\n${note.title}\n`));
      console.log(chalk.dim(`ID: ${note.id}`));
      if (note.folderId) {
        console.log(chalk.dim(`Folder: ${note.folderId}`));
      }
      console.log('');
      console.log(`Created:  ${new Date(note.created).toLocaleString()}`);
      console.log(`Modified: ${new Date(note.modified).toLocaleString()}`);

      if (note.pinned) {
        console.log(chalk.yellow('\n📌 Pinned'));
      }

      // Show content based on format
      if (contentFormat === 'json' && note.contentJson) {
        console.log('');
        console.log(chalk.bold('Content (JSON):'));
        console.log(JSON.stringify(note.contentJson, null, 2));
      } else if (note.content) {
        console.log('');
        console.log(chalk.bold('Content:'));
        console.log(note.content);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to get note:'), message);
      process.exit(1);
    }
  });
