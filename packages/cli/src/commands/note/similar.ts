import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';

interface SimilarNoteResult {
  noteId: string;
  title: string;
  sdId: string;
  folderId: string | null;
  created: number;
  modified: number;
  heading: string | null;
  distance: number;
  inboundLinkCount: number;
  score: number;
  task?: { slug: string; stateColor: string };
}

function formatSimilarResults(results: SimilarNoteResult[]): void {
  results.forEach((result, index) => {
    const rank = chalk.dim(`${index + 1}.`);
    const score = chalk.dim(`(score: ${result.score.toFixed(3)})`);
    const typeLabel = result.task ? chalk.green('[Task]') : chalk.blue('[Note]');
    const titleLine = `${rank} ${typeLabel} ${chalk.bold(result.title)} ${score}`;
    console.log(titleLine);

    if (result.task) {
      console.log(chalk.dim(`   Task: ${result.task.slug}`));
    } else {
      console.log(chalk.dim(`   ID: ${result.noteId.substring(0, 8)}`));
    }

    if (result.heading) {
      console.log(chalk.dim(`   Section: ${result.heading}`));
    }

    console.log('');
  });
}

export function createNoteSimilarCommand(): Command {
  return new Command('similar')
    .description('Find notes and tasks semantically similar to a given note')
    .argument('[note-id]', 'Note ID to find similar content for')
    .option('--limit <n>', 'Max results (default: 10)', (v) => parseInt(v, 10))
    .option('--json', 'Output raw JSON')
    .action(async (noteId: string | undefined, options: { limit?: number; json?: boolean }) => {
      if (!noteId) {
        console.error("error: missing required argument 'note-id'");
        process.exit(1);
      }

      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const response = await client.findSimilarNotes(noteId, options.limit);
        const results = response.results as unknown as SimilarNoteResult[];

        if (options.json) {
          console.log(JSON.stringify(results, null, 2));
          return;
        }

        if (results.length === 0) {
          console.log(chalk.dim('No similar notes or tasks found.'));
          return;
        }

        console.log(chalk.bold(`\nSimilar to note ${noteId.substring(0, 8)}:\n`));
        formatSimilarResults(results);
        console.log(chalk.dim(`Showing ${results.length} result(s)`));
      } catch (error: unknown) {
        console.error(
          chalk.red('Failed to find similar notes:'),
          error instanceof Error ? error.message : String(error)
        );
        process.exit(1);
      }
    });
}

export const noteSimilarCommand = createNoteSimilarCommand();
