import { Command } from 'commander';
import chalk from 'chalk';
import {
  getConfigOrFail,
  getClient,
  getProjectSlug,
  resolveSlugOrExit,
} from '../../utils/index.js';
import { SimilarResultListResponseSchema, type SimilarResult } from '@notecove/shared/schemas';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';

function formatSimilarResults(results: SimilarResult[]): void {
  results.forEach((result, index) => {
    const rank = chalk.dim(`${index + 1}.`);
    const score = chalk.dim(`(score: ${result.score.toFixed(3)})`);
    const typeLabel = result.task ? chalk.green('[Task]') : chalk.blue('[Note]');
    const titleLine = `${rank} ${typeLabel} ${chalk.bold(result.title)} ${score}`;
    console.log(titleLine);

    if (result.task) {
      console.log(chalk.dim(`   Task: ${result.task.slug}`));
    } else {
      console.log(chalk.dim(`   ID: ${result.noteId}`));
    }

    if (result.heading) {
      console.log(chalk.dim(`   Section: ${result.heading}`));
    }

    console.log('');
  });
}

export function createTaskSimilarCommand(): Command {
  return jsonSchemaOption(new Command('similar'))
    .description('Find notes and tasks semantically similar to a given task')
    .argument('[slug]', 'Task slug (e.g., ABC-123) or ID')
    .option('--limit <n>', 'Max results (default: 10)', (v) => parseInt(v, 10))
    .option('--project <slug>', 'Project slug prefix')
    .option('--json', 'Output raw JSON')
    .action(
      async (
        slug: string | undefined,
        options: { limit?: number; project?: string; json?: boolean; jsonSchema?: boolean }
      ) => {
        if (options.jsonSchema) {
          printJsonSchema(SimilarResultListResponseSchema);
          return;
        }
        if (!slug) {
          console.error("error: missing required argument 'slug'");
          process.exit(1);
        }

        const { config } = getConfigOrFail();
        const client = await getClient(config);
        const projectSlug = getProjectSlug(config, options.project);

        try {
          // Resolve slug → noteId (client-side, consistent with all other task endpoints)
          const taskId = await resolveSlugOrExit(client, slug, projectSlug);

          const response = await client.findSimilarTasks(taskId, options.limit);
          const results = response.results;

          if (options.json) {
            printJson(SimilarResultListResponseSchema, results);
            return;
          }

          if (results.length === 0) {
            console.log(chalk.dim('No similar notes or tasks found.'));
            return;
          }

          console.log(chalk.bold(`\nSimilar to task ${slug}:\n`));
          formatSimilarResults(results);
          console.log(chalk.dim(`Showing ${results.length} result(s)`));
        } catch (error: unknown) {
          console.error(
            chalk.red('Failed to find similar tasks:'),
            error instanceof Error ? error.message : String(error)
          );
          process.exit(1);
        }
      }
    );
}

export const taskSimilarCommand = createTaskSimilarCommand();
