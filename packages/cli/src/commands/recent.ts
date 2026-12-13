import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../utils/index.js';
import chalk from 'chalk';
import type { NoteCache } from '@notecove/shared';
import type { TaskSummary } from '@notecove/shared/schemas';
import { RecentSingleResponseSchema, RecentDualResponseSchema } from '@notecove/shared/schemas';
import { jsonSchemaOption } from '../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../utils/json-schema-runtime.js';

interface RecentOptions {
  hot?: boolean;
  cold?: boolean;
  hotDays: number;
  coldDays: number;
  limit: number;
  json?: boolean;
  jsonSchema?: boolean;
}

function formatNotes(notes: NoteCache[], label: string): string {
  if (notes.length === 0) return '';
  const lines: string[] = [`### Notes — ${label}\n`];
  for (const note of notes) {
    const date = new Date(note.modified).toLocaleDateString();
    lines.push(`- **${note.title}** (modified: ${date})`);
    if (note.contentPreview) {
      const preview = note.contentPreview.substring(0, 80);
      lines.push(`  > ${preview}${note.contentPreview.length > 80 ? '...' : ''}`);
    }
    lines.push(`  ID: ${note.id}`);
    lines.push('');
  }
  return lines.join('\n');
}

function formatTasks(tasks: TaskSummary[], label: string): string {
  if (tasks.length === 0) return '';
  const lines: string[] = [`### Tasks — ${label}\n`];
  for (const task of tasks) {
    const date = new Date(task.modified).toLocaleDateString();
    const slugStr = task.slug.full ? `${task.slug.full} — ` : '';
    const stateStr = task.stateName ? ` [${task.stateName}]` : '';
    lines.push(`- ${slugStr}**${task.title}**${stateStr} (modified: ${date})`);
    lines.push(`  ID: ${task.id}`);
    lines.push('');
  }
  return lines.join('\n');
}

export function createRecentCommand() {
  return jsonSchemaOption(new Command('recent'))
    .description(
      'Show recently modified (hot) or long-idle (cold) notes and tasks. Defaults to hot mode.'
    )
    .option('--hot', 'Show recently modified items (default if no mode flag)')
    .option('--cold', 'Show cold items (not modified in --cold-days days)')
    .option('--hot-days <n>', 'Hot threshold in days (default: 7)', (v) => parseInt(v, 10), 7)
    .option('--cold-days <n>', 'Cold threshold in days (default: 30)', (v) => parseInt(v, 10), 30)
    .option(
      '--limit <n>',
      'Max results per type per mode (default: 20)',
      (v) => parseInt(v, 10),
      20
    )
    .option('--json', 'Output raw JSON')
    .action(async (options: RecentOptions) => {
      // Default to hot mode if neither flag is given
      const showHot = options.hot === true || !options.cold;
      const showCold = options.cold === true;
      const dual = showHot && showCold;

      if (options.jsonSchema) {
        printJsonSchema(dual ? RecentDualResponseSchema : RecentSingleResponseSchema);
        return;
      }

      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        let hotNotes: NoteCache[] = [];
        let hotTasks: TaskSummary[] = [];
        let coldNotes: NoteCache[] = [];
        let coldTasks: TaskSummary[] = [];

        if (showHot) {
          const result = (await client.recent({
            days: options.hotDays,
            limit: options.limit,
          })) as { notes: NoteCache[]; tasks: TaskSummary[] };
          hotNotes = result.notes;
          hotTasks = result.tasks;
        }

        if (showCold) {
          const result = (await client.recent({
            cold: true,
            coldDays: options.coldDays,
            limit: options.limit,
          })) as { notes: NoteCache[]; tasks: TaskSummary[] };
          coldNotes = result.notes;
          coldTasks = result.tasks;
        }

        if (options.json) {
          if (dual) {
            printJson(RecentDualResponseSchema, {
              hot: { notes: hotNotes, tasks: hotTasks },
              cold: { notes: coldNotes, tasks: coldTasks },
            });
          } else if (showHot) {
            printJson(RecentSingleResponseSchema, { notes: hotNotes, tasks: hotTasks });
          } else {
            printJson(RecentSingleResponseSchema, { notes: coldNotes, tasks: coldTasks });
          }
          return;
        }

        const sections: string[] = [];

        if (showHot) {
          const label = `last ${options.hotDays} days`;
          const noteSec = formatNotes(hotNotes, label);
          const taskSec = formatTasks(hotTasks, label);
          if (noteSec || taskSec) {
            sections.push(`## Recently Modified\n`);
            if (noteSec) sections.push(noteSec);
            if (taskSec) sections.push(taskSec);
          }
        }

        if (showCold) {
          const label = `idle ${options.coldDays}+ days`;
          const noteSec = formatNotes(coldNotes, label);
          const taskSec = formatTasks(coldTasks, label);
          if (noteSec || taskSec) {
            sections.push(`## Cold Items\n`);
            if (noteSec) sections.push(noteSec);
            if (taskSec) sections.push(taskSec);
          }
        }

        if (sections.length === 0) {
          console.log(chalk.dim('No results.'));
          return;
        }

        console.log(sections.join('\n'));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to get recent items:'), message);
        process.exit(1);
      }
    });
}

export const recentCommand = createRecentCommand();
