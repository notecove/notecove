import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import { DIFF_SOURCE_RATIONALE, type NoteCache } from '@notecove/shared';
import { NoteShowResponseSchema } from '@notecove/shared/schemas';
import { NOTE_SHOW_FORMAT } from '../../utils/json-format.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';

type ContentFormat = 'text' | 'markdown' | 'json' | 'markdown-with-comments';

interface ShowNoteOptions {
  json?: boolean;
  raw?: boolean;
  format?: string;
  jsonFormat?: boolean;
  jsonSchema?: boolean;
  timestamp?: string;
  tag?: string;
}

export function createShowCommand(): Command {
  return jsonSchemaOption(new Command('show'))
    .description('Show note details')
    .argument('[id]', 'Note ID (full or prefix)')
    .option('--json', 'Output as JSON')
    .option(
      '--raw',
      'Output only the note body with no metadata header (for round-tripping into note edit --content-file). ' +
        `Also required when generating a diff for note edit --diff/--diff-file, since ${DIFF_SOURCE_RATIONALE}. ` +
        'Cannot be combined with --json.'
    )
    .option('--json-format', 'Describe the --json output schema and exit')
    .option(
      '--format <format>',
      'Content format: text (plain), markdown (with formatting), json (raw structure), markdown-with-comments (markdown + comment threads in one call) (default: markdown)'
    )
    .option('--timestamp <timestamp>', 'View note at a historical point (ms epoch or ISO 8601)')
    .option('--tag <name>', 'View note at the state captured by a named revision tag')
    .action(async (id: string | undefined, options: ShowNoteOptions) => {
      if (options.jsonFormat) {
        console.log(NOTE_SHOW_FORMAT);
        return;
      }
      if (options.jsonSchema) {
        printJsonSchema(NoteShowResponseSchema);
        return;
      }
      if (!id) {
        console.error("error: missing required argument 'id'");
        process.exit(1);
      }
      if (options.raw && options.json) {
        console.error(chalk.red('--raw and --json cannot be used together'));
        process.exit(1);
      }
      // An explicit --format is always honored. Only when --format was omitted
      // does bare --json fall back to requesting json format (to get contentJson).
      const contentFormat: ContentFormat =
        (options.format as ContentFormat | undefined) ?? (options.json ? 'json' : 'markdown');
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      // Resolve historical timestamp from --timestamp or --tag
      let historicalTimestamp: number | string | undefined;
      if (options.timestamp !== undefined) {
        historicalTimestamp = options.timestamp;
      } else if (options.tag !== undefined) {
        const tags = await client.getNoteHistoryTags(id);
        const matches = (
          tags as Array<{ id: string; name: string; createdAt: number; historyTimestamp?: number }>
        ).filter((t) => t.name === options.tag);
        if (matches.length === 0) {
          console.error(chalk.red(`No tag found with name "${options.tag}"`));
          process.exit(1);
        }
        if (matches.length > 1) {
          console.error(
            chalk.red(
              `ambiguous: ${matches.length} tags named "${options.tag}". Use --timestamp to specify.`
            )
          );
          process.exit(1);
        }
        historicalTimestamp = matches[0].historyTimestamp ?? matches[0].createdAt;
      }

      try {
        const note = (await (historicalTimestamp !== undefined
          ? client.getNote(id, contentFormat, historicalTimestamp)
          : client.getNote(id, contentFormat))) as NoteCache & {
          content?: string;
          contentJson?: unknown;
          historicalAt?: number;
        };

        if (options.json) {
          // Strip redundant content field only when the requested content format is
          // actually json (contentJson is the intended payload in that case).
          if (contentFormat === 'json' && note.contentJson !== undefined) {
            delete note.content;
          }
          printJson(NoteShowResponseSchema, note);
          return;
        }

        if (options.raw) {
          if (contentFormat === 'json') {
            if (note.contentJson !== undefined) {
              console.log(JSON.stringify(note.contentJson, null, 2));
            }
          } else if (note.content) {
            console.log(note.content);
          }
          return;
        }

        // text format: output only the raw content, no metadata headers
        if (contentFormat === 'text') {
          if (note.content) {
            console.log(note.content);
          }
          return;
        }

        if (note.historicalAt !== undefined) {
          console.log(
            chalk.yellow(
              `\n[Viewing historical state at ${new Date(note.historicalAt).toLocaleString()}]\n`
            )
          );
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
}

export const showCommand = createShowCommand();
