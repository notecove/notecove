import { Command } from 'commander';
import {
  getConfigOrFail,
  getClient,
  getProjectSlug,
  resolveSlugOrExit,
  resolveSlugsOrExit,
} from '../../utils/index.js';
import { readContentFromPath } from '../../utils/content-source.js';
import type { CreateTaskOptions } from '../../types.js';
import { TASK_CREATE_FORMAT } from '../../utils/json-format.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { TaskSummarySchema } from '@notecove/shared/schemas';
import chalk from 'chalk';

// Helper to collect multiple values
function collect(value: string, previous: string[]): string[] {
  return previous.concat([value]);
}

export function createCreateCommand() {
  return jsonSchemaOption(new Command('create'))
    .description('Create a new task')
    .argument('[title]', 'Task title')
    .option('--state <name>', 'State name')
    .option('--type <type>', 'Task type ID (can be specified multiple times)', collect, [])
    .option('--priority <n>', 'Priority (1-5)', parseInt)
    .option('--folder <id>', 'Folder ID')
    .option('--parent <slug>', 'Parent task slug')
    .option('--block <slug>', 'Add blocking task (can use multiple times)', collect, [])
    .option('--project <slug>', 'Project slug prefix')
    .option('--discovered-from <slug>', 'Add discovered-from relationship')
    .option('--content <text>', 'Task content/description')
    .option('--content-file <path>', 'Read content from file')
    .option('--assignee <id>', 'Assignee identifier (e.g. "@drew", "claude")')
    .option(
      '--content-format <format>',
      'Content format: text (plain), markdown (with formatting), json (ProseMirror structure)',
      'text'
    )
    .option('--json', 'Output as JSON')
    .option('--json-format', 'Describe the --json output schema and exit')
    .action(
      async (
        title: string | undefined,
        options: CreateTaskOptions & { jsonFormat?: boolean; jsonSchema?: boolean }
      ) => {
        if (options.jsonFormat) {
          console.log(TASK_CREATE_FORMAT);
          return;
        }
        if (options.jsonSchema) {
          printJsonSchema(TaskSummarySchema);
          return;
        }
        if (!title) {
          console.error("error: missing required argument 'title'");
          process.exit(1);
        }
        const { config } = getConfigOrFail();
        const projectSlug = getProjectSlug(config, options.project);
        const client = await getClient(config);

        try {
          // Resolve content from file (or stdin when path is '-') if specified
          let content = options.content;
          if (options.contentFile) {
            if (content) {
              console.error(chalk.red('Error: Cannot specify both --content and --content-file'));
              process.exit(1);
            }
            try {
              content = await readContentFromPath(options.contentFile);
            } catch (err) {
              const message = err instanceof Error ? err.message : String(err);
              console.error(chalk.red(`Failed to read file ${options.contentFile}:`), message);
              process.exit(1);
            }
          }

          // Resolve parent slug if provided
          let parentTaskId: string | undefined;
          if (options.parent) {
            parentTaskId = await resolveSlugOrExit(client, options.parent, projectSlug);
          }

          // Validate priority
          if (options.priority !== undefined) {
            if (options.priority < 1 || options.priority > 5) {
              console.error(chalk.red('Priority must be between 1 and 5'));
              process.exit(1);
            }
          }

          // Create the task
          const task = await client.createTask({
            title,
            projectSlugPrefix: projectSlug,
            stateId: options.state,
            typeIds: options.type && options.type.length > 0 ? options.type : undefined,
            priority: options.priority,
            folderId: options.folder,
            parentTaskId,
            content,
            contentFormat: options.contentFormat,
            assigneeId: options.assignee,
          });

          const taskId = task.id;

          // Add blocking relationships if specified
          if (options.block && options.block.length > 0) {
            const blockerIds = await resolveSlugsOrExit(client, options.block, projectSlug);
            for (const blockerId of blockerIds) {
              const result = await client.addBlockingTask(taskId, blockerId);
              if (result.warning) {
                console.log(chalk.yellow(`Warning: ${result.warning}`));
              }
            }
          }

          // Add discovered-from relationship if specified
          if (options.discoveredFrom) {
            const sourceId = await resolveSlugOrExit(client, options.discoveredFrom, projectSlug);
            await client.addDiscoveredFrom(taskId, sourceId);
          }

          // JSON output
          if (options.json) {
            printJson(TaskSummarySchema, task);
            return;
          }

          // Display results
          console.log(chalk.green('✓ Task created'));
          console.log(`  Slug: ${chalk.cyan(task.slug.full)}`);
          console.log(`  Title: ${task.title}`);
          if (task.stateName) {
            console.log(`  State: ${task.stateName}`);
          }
          if (task.priority) {
            console.log(`  Priority: P${task.priority}`);
          }
          if (task.typeNames && task.typeNames.length > 0) {
            console.log(`  Type: ${task.typeNames.join(', ')}`);
          }
          if (parentTaskId) {
            console.log(`  Parent: ${options.parent}`);
          }
          if (options.block && options.block.length > 0) {
            console.log(`  Blockers: ${options.block.length} added`);
          }
          if (options.discoveredFrom) {
            console.log(`  Discovered from: ${options.discoveredFrom}`);
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error(chalk.red('Failed to create task:'), message);
          process.exit(1);
        }
      }
    );
}

export const createCommand = createCreateCommand();
