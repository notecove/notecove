import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import {
  HistorySessionListResponseSchema,
  HistoryTagListResponseSchema,
} from '@notecove/shared/schemas';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';

function parseTimestampOption(val: string): number | string {
  if (/^\d+$/.test(val)) return parseInt(val, 10);
  if (isNaN(Date.parse(val))) throw new Error(`Invalid timestamp: "${val}"`);
  return val;
}

/**
 * Factory: creates a fresh Command instance each call.
 * Commander Command objects are stateful — option values persist across
 * parseAsync calls on the same instance. Using a factory ensures test
 * isolation when tests share the module.
 */
export function createTaskHistoryCommand(): Command {
  const historyCommand = new Command('history').description('View and manage task edit history');

  // ---------------------------------------------------------------------------
  // list
  // ---------------------------------------------------------------------------

  jsonSchemaOption(
    historyCommand
      .command('list')
      .description('List editing sessions for a task')
      .argument('<task-id>', 'Task ID')
      .option('--json', 'Output as JSON')
  ).action(async (taskId: string, options: { json?: boolean; jsonSchema?: boolean }) => {
    if (options.jsonSchema) {
      printJsonSchema(HistorySessionListResponseSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    const sessions = await client.getTaskHistorySessions(taskId);

    if (options.json) {
      printJson(HistorySessionListResponseSchema, sessions);
      return;
    }

    if (sessions.length === 0) {
      console.log(chalk.yellow('No history found for this task'));
      return;
    }

    console.log(
      chalk.bold(`\nHistory for task ${chalk.cyan(taskId)} (${sessions.length} sessions):\n`)
    );

    for (const session of sessions) {
      const start = new Date(session.startTime).toLocaleString();
      const end = new Date(session.endTime).toLocaleString();
      const tagNames = session.tags.map((t: { name: string }) => t.name).join(', ');

      console.log(chalk.gray(`Session: ${session.id}`));
      console.log(`  ${start} – ${end}`);
      console.log(`  ${session.updateCount} updates · ${session.instanceIds.join(', ')}`);
      if (tagNames) {
        console.log(`  ${chalk.cyan('Tags: ' + tagNames)}`);
      }
      console.log();
    }
  });

  // ---------------------------------------------------------------------------
  // tag
  // ---------------------------------------------------------------------------

  const tagCommand = new Command('tag').description('Manage revision tags on a task');
  historyCommand.addCommand(tagCommand);

  // tag list
  jsonSchemaOption(
    tagCommand
      .command('list')
      .description('List revision tags on a task')
      .argument('<task-id>', 'Task ID')
      .option('--json', 'Output as JSON')
  ).action(async (taskId: string, options: { json?: boolean; jsonSchema?: boolean }) => {
    if (options.jsonSchema) {
      printJsonSchema(HistoryTagListResponseSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    const tags = await client.getTaskHistoryTags(taskId);

    if (options.json) {
      printJson(HistoryTagListResponseSchema, tags);
      return;
    }

    if (tags.length === 0) {
      console.log(chalk.yellow('No tags found for this task'));
      return;
    }

    console.log(chalk.bold(`\nTags for task ${chalk.cyan(taskId)}:\n`));
    for (const tag of tags) {
      const date = new Date(tag.createdAt).toLocaleString();
      console.log(`  ${chalk.cyan(tag.id)}  ${chalk.bold(tag.name)}  ${chalk.gray(date)}`);
    }
  });

  // tag add
  tagCommand
    .command('add')
    .description('Add a revision tag')
    .argument('<task-id>', 'Task ID')
    .argument('<name>', 'Tag name')
    .option('--at <timestamp>', 'Timestamp to tag (ms epoch or ISO 8601)', parseTimestampOption)
    .action(async (taskId: string, name: string, options: { at?: number | string }) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      const tag =
        options.at !== undefined
          ? await client.addTaskHistoryTag(taskId, name, options.at)
          : await client.addTaskHistoryTag(taskId, name);
      console.log(chalk.green(`Added tag: ${tag.id}  "${tag.name}"`));
    });

  // tag remove
  tagCommand
    .command('remove')
    .description('Remove a revision tag')
    .argument('[task-id]', 'Task ID')
    .argument('[tag-id]', 'Tag ID (mutually exclusive with --name)')
    .option('--name <name>', 'Remove tag by name (errors if ambiguous)')
    .action(
      async (taskId: string | undefined, tagId: string | undefined, options: { name?: string }) => {
        if (!taskId) {
          console.error(chalk.red('Error: task-id is required'));
          process.exit(1);
        }
        if (!tagId && !options.name) {
          console.error(chalk.red('Error: either tag-id or --name is required'));
          process.exit(1);
        }

        const { config } = getConfigOrFail();
        const client = await getClient(config);

        let resolvedTagId: string;
        if (options.name) {
          const tags = await client.getTaskHistoryTags(taskId);
          const matches = tags.filter((t: { name: string }) => t.name === options.name);
          if (matches.length === 0) {
            console.error(chalk.red(`No tag found with name "${options.name}"`));
            process.exit(1);
          }
          if (matches.length > 1) {
            console.error(
              chalk.red(
                `ambiguous: ${matches.length} tags named "${options.name}". Use tag-id to specify.`
              )
            );
            process.exit(1);
          }
          resolvedTagId = (matches[0] as { id: string }).id;
        } else {
          resolvedTagId = tagId!;
        }

        await client.removeTaskHistoryTag(taskId, resolvedTagId);
        console.log(chalk.green(`Removed tag ${resolvedTagId}`));
      }
    );

  return historyCommand;
}
