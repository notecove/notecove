import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

interface RecentNoteOptions {
  hot?: boolean;
  cold?: boolean;
  hotDays: number;
  coldDays: number;
  limit: number;
  json?: boolean;
}

type NoteItem = { id: string; title: string; modified: number; contentPreview?: string };

function formatNotesList(notes: NoteItem[], label: string): string {
  if (notes.length === 0) return '';

  const lines: string[] = [`## ${label}\n`];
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

export function createRecentCommand() {
  return new Command('recent')
    .description(
      'Show recently modified (hot) or long-idle (cold) notes. Defaults to hot mode (last 7 days).'
    )
    .option('--hot', 'Show recently modified notes (default if no mode flag)')
    .option('--cold', 'Show cold notes (not modified in --cold-days days)')
    .option('--hot-days <n>', 'Hot threshold in days (default: 7)', (v) => parseInt(v, 10), 7)
    .option('--cold-days <n>', 'Cold threshold in days (default: 30)', (v) => parseInt(v, 10), 30)
    .option('--limit <n>', 'Max results per mode (default: 20)', (v) => parseInt(v, 10), 20)
    .option('--json', 'Output raw JSON')
    .action(async (options: RecentNoteOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      // Default to hot mode if neither flag is given
      const showHot = options.hot === true || !options.cold;
      const showCold = options.cold === true;

      try {
        let hotNotes: NoteItem[] = [];
        let coldNotes: NoteItem[] = [];

        if (showHot) {
          const result = (await client.recentNotes({
            days: options.hotDays,
            limit: options.limit,
          })) as { notes: NoteItem[] };
          hotNotes = result.notes;
        }

        if (showCold) {
          const result = (await client.recentNotes({
            cold: true,
            coldDays: options.coldDays,
            limit: options.limit,
          })) as { notes: NoteItem[] };
          coldNotes = result.notes;
        }

        if (options.json) {
          if (showHot && showCold) {
            console.log(JSON.stringify({ hot: hotNotes, cold: coldNotes }, null, 2));
          } else {
            console.log(JSON.stringify(showHot ? hotNotes : coldNotes, null, 2));
          }
          return;
        }

        const sections: string[] = [];

        if (showHot) {
          const label = `Recently Modified Notes (last ${options.hotDays} days)`;
          const section = formatNotesList(hotNotes, label);
          if (section) sections.push(section);
        }

        if (showCold) {
          const label = `Cold Notes (not modified in ${options.coldDays} days)`;
          const section = formatNotesList(coldNotes, label);
          if (section) sections.push(section);
        }

        if (sections.length === 0) {
          console.log(chalk.dim('No results.'));
          return;
        }

        console.log(sections.join('\n'));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to get recent notes:'), message);
        process.exit(1);
      }
    });
}

export const recentCommand = createRecentCommand();
