import { Command } from 'commander';
import {
  getConfigOrFail,
  getClient,
  getProjectSlug,
  resolveTaskOrExit,
} from '../../utils/index.js';
import chalk from 'chalk';
import * as readline from 'readline/promises';
import { stdin as input, stdout as output } from 'process';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { TaskSummarySchema } from '@notecove/shared/schemas';

interface DeleteTaskOptions {
  project?: string;
  force?: boolean;
  yes?: boolean;
  json?: boolean;
  jsonSchema?: boolean;
}

export function createDeleteCommand() {
  return jsonSchemaOption(new Command('delete'))
    .description('Delete a task (soft delete)')
    .argument('<slug>', 'Task slug (e.g., ABC-123)')
    .option('--project <slug>', 'Project slug prefix')
    .option('--force', 'Skip confirmation prompt')
    .option('-y, --yes', 'Skip confirmation prompt (alias for --force)')
    .option('--json', 'Output deleted task as JSON (skips interactive prompt)')
    .action(async (slug: string, options: DeleteTaskOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(TaskSummarySchema);
        return;
      }
      const { config } = getConfigOrFail();
      const projectSlug = getProjectSlug(config, options.project, slug);
      const client = await getClient(config);

      try {
        // Resolve slug and fetch task metadata in a single call
        const task = await resolveTaskOrExit(client, slug, projectSlug);
        const taskId = task.id;

        // Confirmation prompt unless --force, --yes, --json, or stdin is not a TTY
        if (!options.force && !options.yes && !options.json && process.stdin.isTTY) {
          const rl = readline.createInterface({ input, output });
          const answer = await rl.question(
            chalk.yellow(
              `Delete task "${chalk.bold(task.title)}" (${chalk.cyan(task.slug.full)})? [y/N] `
            )
          );
          rl.close();

          if (answer.toLowerCase() !== 'y' && answer.toLowerCase() !== 'yes') {
            console.log('Cancelled.');
            return;
          }
        }

        // Delete the task
        await client.deleteTask(taskId);

        if (options.json) {
          printJson(TaskSummarySchema, task);
          return;
        }

        console.log(chalk.green('✓ Task deleted'));
        console.log(`  ${chalk.cyan(task.slug.full)}: ${task.title}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to delete task:'), message);
        process.exit(1);
      }
    });
}

export const deleteCommand = createDeleteCommand();
