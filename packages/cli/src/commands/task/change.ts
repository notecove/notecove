import { Command } from 'commander';
import {
  getConfigOrFail,
  getClient,
  getProjectSlug,
  resolveSlugOrExit,
  resolveSlugsOrExit,
} from '../../utils/index.js';
import { readContentFromPath } from '../../utils/content-source.js';
import chalk from 'chalk';
import { TASK_CHANGE_FORMAT } from '../../utils/json-format.js';
import { validateBatchFile, executeBatch } from './change-batch.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { TaskSummarySchema, TaskChangeBatchResponseSchema } from '@notecove/shared/schemas';

type ContentFormat = 'text' | 'markdown' | 'json';

interface ChangeTaskOptions {
  project?: string;
  title?: string;
  state?: string;
  priority?: number;
  type?: string;
  content?: string;
  contentFile?: string;
  contentFormat?: ContentFormat;
  replace?: boolean;
  parent?: string | false;
  block?: string[];
  unblock?: string[];
  discoveredFrom?: string;
  moveToProject?: string;
  allowPlaintext?: boolean;
  moveToDefaultFolder?: boolean;
  batch?: string;
  assignee?: string | false;
  json?: boolean;
}

// Helper to collect multiple values
function collect(value: string, previous: string[]): string[] {
  return previous.concat([value]);
}

export function createChangeCommand() {
  return jsonSchemaOption(new Command('change'))
    .description('Update task properties')
    .argument('[slug]', 'Task slug (e.g., ABC-123)')
    .option('--project <slug>', 'Project slug prefix')
    .option('--title <text>', 'New task title')
    .option('--state <name>', 'New state name')
    .option('--priority <n>', 'New priority (1-5)', parseInt)
    .option('--type <name>', 'New type name')
    .option('--content <text>', 'New task content/description')
    .option('--content-file <path>', 'Read new content from file (use - for stdin)')
    .option(
      '--content-format <format>',
      'Content format: text (plain), markdown (with formatting), json (ProseMirror structure)',
      'text'
    )
    .option(
      '--replace',
      'Force full content replacement instead of surgical diff (useful when you want to discard all comment anchors)'
    )
    .option('--parent <slug>', 'Set parent task')
    .option('--no-parent', 'Remove parent task')
    .option('--block <slug>', 'Add blocking task (can use multiple times)', collect, [])
    .option('--unblock <slug>', 'Remove blocking task (can use multiple times)', collect, [])
    .option('--discovered-from <slug>', 'Add discovered-from relationship')
    .option('--move-to-project <prefix>', 'Move task to a different project by slug prefix')
    .option(
      '--allow-plaintext',
      'Allow moving a task from an encrypted storage directory into an unencrypted one'
    )
    .option(
      '--move-to-default-folder',
      "Use target project's default folder (default: keep current folder)"
    )
    .option(
      '--batch <file>',
      'Apply multiple changes from a JSON file (mutually exclusive with slug)'
    )
    .option('--assignee <id>', 'Set assignee (e.g. "@drew", "claude")')
    .option('--no-assignee', 'Remove assignee (clear the field)')
    .option('--json', 'Output as JSON')
    .option('--json-format', 'Describe the --json input/output schema and exit')
    .action(
      async (
        slug: string | undefined,
        options: ChangeTaskOptions & { jsonFormat?: boolean; jsonSchema?: boolean }
      ) => {
        if (options.jsonFormat) {
          console.log(TASK_CHANGE_FORMAT);
          return;
        }
        if (options.jsonSchema) {
          if (options.batch) {
            printJsonSchema(TaskChangeBatchResponseSchema);
          } else {
            printJsonSchema(TaskSummarySchema);
          }
          return;
        }

        // --batch mode: read operations from file, apply each, report results
        if (options.batch) {
          if (slug) {
            console.error(chalk.red('Error: --batch and a task slug cannot be used together'));
            process.exit(1);
          }

          const { config } = getConfigOrFail();
          const client = await getClient(config);

          let operations;
          try {
            operations = validateBatchFile(options.batch);
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            console.error(chalk.red('Failed to read batch file:'), message);
            process.exit(1);
          }

          const results = await executeBatch(client, operations);
          const succeeded = results.filter((r) => r.success).length;
          const failed = results.length - succeeded;

          if (options.json) {
            printJson(TaskChangeBatchResponseSchema, {
              results,
              summary: { total: results.length, succeeded, failed },
            });
          } else {
            for (const r of results) {
              if (r.success) {
                console.log(chalk.green(`✓ ${r.slug}: updated`));
                if (r.warnings && r.warnings.length > 0) {
                  for (const w of r.warnings) {
                    console.log(chalk.yellow(`  Warning: ${w}`));
                  }
                }
              } else {
                console.log(chalk.red(`✗ ${r.slug}: ${r.error}`));
              }
            }
            console.log(`${results.length} operations: ${succeeded} succeeded, ${failed} failed`);
          }

          if (failed > 0) {
            process.exit(1);
          }
          return;
        }

        if (!slug) {
          console.error("error: missing required argument 'slug'");
          process.exit(1);
        }
        const { config } = getConfigOrFail();
        const projectSlug = getProjectSlug(config, options.project, slug);
        const client = await getClient(config);

        // Validate that at least one option is provided
        const hasFieldUpdate =
          options.title ||
          options.state ||
          options.priority !== undefined ||
          options.type ||
          options.content !== undefined ||
          options.contentFile !== undefined ||
          options.parent !== undefined ||
          options.assignee !== undefined;
        const hasRelationshipUpdate =
          (options.block && options.block.length > 0) ||
          (options.unblock && options.unblock.length > 0) ||
          options.discoveredFrom;
        const hasMoveUpdate = !!options.moveToProject;

        if (!hasFieldUpdate && !hasRelationshipUpdate && !hasMoveUpdate) {
          console.error(chalk.red('Error: At least one option must be provided'));
          console.log(
            'Field options: --title, --state, --priority, --type, --content, --parent, --no-parent'
          );
          console.log('Relationship options: --block, --unblock, --discovered-from');
          console.log('Move options: --move-to-project');
          process.exit(1);
        }

        try {
          // Resolve slug to task ID
          const taskId = await resolveSlugOrExit(client, slug, projectSlug);

          // Build the updates object for field changes
          const updates: {
            title?: string;
            stateId?: string;
            priority?: number;
            typeId?: string | null;
            parentTaskId?: string | null;
            assigneeId?: string | null;
          } = {};

          let hasUpdates = false;

          if (options.title) {
            updates.title = options.title;
            hasUpdates = true;
          }

          if (options.priority !== undefined) {
            if (options.priority < 1 || options.priority > 5) {
              console.error(chalk.red('Priority must be between 1 and 5'));
              process.exit(1);
            }
            updates.priority = options.priority;
            hasUpdates = true;
          }

          if (options.state) {
            updates.stateId = options.state;
            hasUpdates = true;
          }

          if (options.type) {
            updates.typeId = options.type;
            hasUpdates = true;
          }

          // Handle parent task
          if (options.parent === false) {
            updates.parentTaskId = null;
            hasUpdates = true;
          } else if (options.parent) {
            const parentId = await resolveSlugOrExit(client, options.parent, projectSlug);
            updates.parentTaskId = parentId;
            hasUpdates = true;
          }

          // Handle assignee (false = --no-assignee clears, string = sets)
          if (options.assignee === false) {
            updates.assigneeId = null;
            hasUpdates = true;
          } else if (options.assignee) {
            updates.assigneeId = options.assignee;
            hasUpdates = true;
          }

          // Apply field updates
          if (hasUpdates) {
            await client.updateTask(taskId, updates);
          }

          // Handle content update (separate API call)
          if (options.contentFile !== undefined) {
            if (options.content !== undefined) {
              console.error(chalk.red('Error: Cannot specify both --content and --content-file'));
              process.exit(1);
            }
            const fileContent = await readContentFromPath(options.contentFile);
            const contentFormat = options.contentFormat || 'text';
            await client.updateTaskContent(taskId, fileContent, contentFormat, options.replace);
          } else if (options.content !== undefined) {
            const contentFormat = options.contentFormat || 'text';
            await client.updateTaskContent(taskId, options.content, contentFormat, options.replace);
          }

          // Handle blocking relationships
          if (options.block && options.block.length > 0) {
            const blockerIds = await resolveSlugsOrExit(client, options.block, projectSlug);
            for (const blockerId of blockerIds) {
              const result = await client.addBlockingTask(taskId, blockerId);
              if (result.warning) {
                console.log(chalk.yellow(`Warning: ${result.warning}`));
              }
            }
          }

          if (options.unblock && options.unblock.length > 0) {
            const blockerIds = await resolveSlugsOrExit(client, options.unblock, projectSlug);
            for (const blockerId of blockerIds) {
              await client.removeBlockingTask(taskId, blockerId);
            }
          }

          // Handle discovered-from
          if (options.discoveredFrom) {
            const sourceId = await resolveSlugOrExit(client, options.discoveredFrom, projectSlug);
            await client.addDiscoveredFrom(taskId, sourceId);
          }

          // Handle move-to-project (separate path — returns moved task directly)
          if (options.moveToProject) {
            const movedTask = await client.moveTaskToProject(taskId, options.moveToProject, {
              moveToDefaultFolder: options.moveToDefaultFolder ?? false,
              stateId: options.state,
              typeId: options.type,
              confirmPlaintext: options.allowPlaintext,
            });

            if (options.json) {
              printJson(TaskSummarySchema, movedTask);
              return;
            }

            console.log(chalk.green(`✓ Task moved to ${options.moveToProject}`));
            console.log(
              `  ${chalk.cyan(slug)} → ${chalk.cyan(movedTask.slug.full)}: ${movedTask.title}`
            );
            if (movedTask.stateName) {
              console.log(`  State: ${movedTask.stateName}`);
            }
            return;
          }

          // Show result
          const task = await client.getTask(taskId);

          // JSON output
          if (options.json) {
            printJson(TaskSummarySchema, task);
            return;
          }

          console.log(chalk.green('✓ Task updated'));
          console.log(`  ${chalk.cyan(task.slug.full)}: ${task.title}`);
          if (options.title) {
            console.log(`  Title: ${task.title}`);
          }
          if (options.state && task.stateName) {
            console.log(`  State: ${task.stateName}`);
          }
          if (options.priority !== undefined) {
            console.log(`  Priority: ${task.priority || 'None'}`);
          }
          if (options.type && task.typeNames && task.typeNames.length > 0) {
            console.log(`  Type: ${task.typeNames.join(', ')}`);
          }
          if (options.content !== undefined || options.contentFile !== undefined) {
            console.log(`  Content: Updated`);
          }
          if (options.parent !== undefined) {
            if (task.parentTaskId) {
              const parent = await client.getTask(task.parentTaskId);
              console.log(`  Parent: ${chalk.cyan(parent.slug.full)}`);
            } else {
              console.log(`  Parent: None`);
            }
          }
          if (options.block && options.block.length > 0) {
            console.log(`  Added ${options.block.length} blocker(s)`);
          }
          if (options.unblock && options.unblock.length > 0) {
            console.log(`  Removed ${options.unblock.length} blocker(s)`);
          }
          if (options.discoveredFrom) {
            console.log(`  Discovered-from relationship added`);
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error(chalk.red('Failed to update task:'), message);
          if (message.includes('Confirmation is required')) {
            console.error(chalk.dim('\nHint: pass --allow-plaintext to confirm.'));
          }
          process.exit(1);
        }
      }
    );
}

export const changeCommand = createChangeCommand();
