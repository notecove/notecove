import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../utils/index.js';
import chalk from 'chalk';

interface RecentOptions {
  hot?: boolean;
  cold?: boolean;
  hotDays: number;
  coldDays: number;
  limit: number;
  json?: boolean;
}

type NoteItem = { id: string; title: string; modified: number; contentPreview?: string };
type TaskItem = {
  id: string;
  title: string;
  modified: number;
  stateName?: string;
  slug?: { full: string };
};

function formatNotes(notes: NoteItem[], label: string): string {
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

function formatTasks(tasks: TaskItem[], label: string): string {
  if (tasks.length === 0) return '';
  const lines: string[] = [`### Tasks — ${label}\n`];
  for (const task of tasks) {
    const date = new Date(task.modified).toLocaleDateString();
    const slugStr = task.slug?.full ? `${task.slug.full} — ` : '';
    const stateStr = task.stateName ? ` [${task.stateName}]` : '';
    lines.push(`- ${slugStr}**${task.title}**${stateStr} (modified: ${date})`);
    lines.push(`  ID: ${task.id}`);
    lines.push('');
  }
  return lines.join('\n');
}

export function createRecentCommand() {
  return new Command('recent')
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
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      // Default to hot mode if neither flag is given
      const showHot = options.hot === true || !options.cold;
      const showCold = options.cold === true;

      try {
        let hotNotes: NoteItem[] = [];
        let hotTasks: TaskItem[] = [];
        let coldNotes: NoteItem[] = [];
        let coldTasks: TaskItem[] = [];

        if (showHot) {
          const result = (await client.recent({
            days: options.hotDays,
            limit: options.limit,
          })) as { notes: NoteItem[]; tasks: TaskItem[] };
          hotNotes = result.notes;
          hotTasks = result.tasks;
        }

        if (showCold) {
          const result = (await client.recent({
            cold: true,
            coldDays: options.coldDays,
            limit: options.limit,
          })) as { notes: NoteItem[]; tasks: TaskItem[] };
          coldNotes = result.notes;
          coldTasks = result.tasks;
        }

        if (options.json) {
          if (showHot && showCold) {
            console.log(
              JSON.stringify(
                {
                  hot: { notes: hotNotes, tasks: hotTasks },
                  cold: { notes: coldNotes, tasks: coldTasks },
                },
                null,
                2
              )
            );
          } else if (showHot) {
            console.log(JSON.stringify({ notes: hotNotes, tasks: hotTasks }, null, 2));
          } else {
            console.log(JSON.stringify({ notes: coldNotes, tasks: coldTasks }, null, 2));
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
