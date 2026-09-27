import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import type { NoteCache } from '@notecove/shared';
import { NOTE_LIST_FORMAT } from '../../utils/json-format.js';

interface ListNoteOptions {
  folder?: string;
  limit?: number;
  offset?: number;
  json?: boolean;
  jsonFormat?: boolean;
  fields?: string;
}

export function createListCommand() {
  return new Command('list')
    .description('List notes (default limit: 50; use --limit / --offset to paginate)')
    .option('--folder <id>', 'Filter by folder ID')
    .option('--limit <n>', 'Limit number of results', (val) => parseInt(val, 10), 50)
    .option('--offset <n>', 'Offset for pagination', (val) => parseInt(val, 10), 0)
    .option(
      '--fields <list>',
      'Comma-separated fields to return (default omits contentText; add it to include full note content)'
    )
    .option('--json', 'Output as JSON')
    .option('--json-format', 'Describe the --json output schema and exit')
    .action(async (options: ListNoteOptions) => {
      if (options.jsonFormat) {
        console.log(NOTE_LIST_FORMAT);
        return;
      }
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const result = (await client.listNotes({
          folderId: options.folder,
          limit: options.limit,
          offset: options.offset,
          fields: options.fields,
        })) as { notes: NoteCache[] };

        const notes = result.notes;

        if (options.json) {
          console.log(JSON.stringify(notes, null, 2));
          return;
        }

        if (notes.length === 0) {
          console.log(chalk.yellow('No notes found.'));
          return;
        }

        console.log(chalk.bold(`\nNotes (${notes.length}):\n`));

        for (const note of notes) {
          const id = chalk.cyan(note.id ?? '');
          const modified =
            note.modified !== undefined
              ? ` ${chalk.gray(`(${new Date(note.modified).toLocaleDateString()})`)}`
              : '';
          const preview = note.contentPreview
            ? chalk.dim(
                ` - ${note.contentPreview.substring(0, 60)}${note.contentPreview.length > 60 ? '...' : ''}`
              )
            : '';

          console.log(`${id} ${chalk.bold(note.title ?? '')}${modified}${preview}`);
        }
        console.log();

        if (notes.length >= (options.limit ?? 50)) {
          const nextOffset = (options.offset ?? 0) + notes.length;
          console.log(
            chalk.yellow(
              `⚠  Showing ${notes.length} results (limit reached). Use --offset ${nextOffset} --limit ${options.limit ?? 50} to get the next page, or increase --limit.`
            )
          );
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to list notes:'), message);
        process.exit(1);
      }
    });
}

export const listCommand = createListCommand();
