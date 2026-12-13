import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import type { TaskSummary } from '@notecove/shared/schemas';
import {
  TaskRecentSingleResponseSchema,
  TaskRecentDualResponseSchema,
} from '@notecove/shared/schemas';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';

interface RecentTaskOptions {
  hot?: boolean;
  cold?: boolean;
  hotDays: number;
  coldDays: number;
  limit: number;
  json?: boolean;
  jsonSchema?: boolean;
}

function formatTasksList(tasks: TaskSummary[], label: string): string {
  if (tasks.length === 0) return '';

  const lines: string[] = [`## ${label}\n`];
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
      'Show recently modified (hot) or long-idle (cold) tasks. Defaults to hot mode (last 7 days).'
    )
    .option('--hot', 'Show recently modified tasks (default if no mode flag)')
    .option('--cold', 'Show cold tasks (not modified in --cold-days days)')
    .option('--hot-days <n>', 'Hot threshold in days (default: 7)', (v) => parseInt(v, 10), 7)
    .option('--cold-days <n>', 'Cold threshold in days (default: 30)', (v) => parseInt(v, 10), 30)
    .option('--limit <n>', 'Max results per mode (default: 20)', (v) => parseInt(v, 10), 20)
    .option('--json', 'Output raw JSON')
    .action(async (options: RecentTaskOptions) => {
      // Default to hot mode if neither flag is given
      const showHot = options.hot === true || !options.cold;
      const showCold = options.cold === true;
      const dual = showHot && showCold;

      if (options.jsonSchema) {
        printJsonSchema(dual ? TaskRecentDualResponseSchema : TaskRecentSingleResponseSchema);
        return;
      }

      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        let hotTasks: TaskSummary[] = [];
        let coldTasks: TaskSummary[] = [];

        if (showHot) {
          const result = (await client.recentTasks({
            days: options.hotDays,
            limit: options.limit,
          })) as { tasks: TaskSummary[] };
          hotTasks = result.tasks;
        }

        if (showCold) {
          const result = (await client.recentTasks({
            cold: true,
            coldDays: options.coldDays,
            limit: options.limit,
          })) as { tasks: TaskSummary[] };
          coldTasks = result.tasks;
        }

        if (options.json) {
          if (dual) {
            printJson(TaskRecentDualResponseSchema, { hot: hotTasks, cold: coldTasks });
          } else {
            printJson(TaskRecentSingleResponseSchema, showHot ? hotTasks : coldTasks);
          }
          return;
        }

        const sections: string[] = [];

        if (showHot) {
          const label = `Recently Modified Tasks (last ${options.hotDays} days)`;
          const section = formatTasksList(hotTasks, label);
          if (section) sections.push(section);
        }

        if (showCold) {
          const label = `Cold Tasks (not modified in ${options.coldDays} days)`;
          const section = formatTasksList(coldTasks, label);
          if (section) sections.push(section);
        }

        if (sections.length === 0) {
          console.log(chalk.dim('No results.'));
          return;
        }

        console.log(sections.join('\n'));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to get recent tasks:'), message);
        process.exit(1);
      }
    });
}

export const recentCommand = createRecentCommand();
