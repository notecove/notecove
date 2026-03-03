import { Command } from 'commander';
import {
  getConfigOrFail,
  getClient,
  getProjectSlug,
  resolveSlugOrExit,
  resolveSlugsOrExit,
} from '../../utils/index.js';
import chalk from 'chalk';

type ContentFormat = 'text' | 'markdown' | 'json';

interface ChangeTaskOptions {
  project?: string;
  title?: string;
  state?: string;
  priority?: number;
  type?: string;
  color?: string;
  content?: string;
  contentFormat?: ContentFormat;
  parent?: string | false;
  block?: string[];
  unblock?: string[];
  discoveredFrom?: string;
  json?: boolean;
}

// Helper to collect multiple values
function collect(value: string, previous: string[]): string[] {
  return previous.concat([value]);
}

export function createChangeCommand() {
  return new Command('change')
    .description('Update task properties')
    .argument('<slug>', 'Task slug (e.g., ABC-123)')
    .option('--project <slug>', 'Project slug prefix')
    .option('--title <text>', 'New task title')
    .option('--state <name>', 'New state name')
    .option('--priority <n>', 'New priority (1-5)', parseInt)
    .option('--type <name>', 'New type name')
    .option('--color <color>', 'New color (hex color)')
    .option('--content <text>', 'New task content/description')
    .option(
      '--content-format <format>',
      'Content format: text (plain), markdown (with formatting), json (ProseMirror structure)',
      'text'
    )
    .option('--parent <slug>', 'Set parent task')
    .option('--no-parent', 'Remove parent task')
    .option('--block <slug>', 'Add blocking task (can use multiple times)', collect, [])
    .option('--unblock <slug>', 'Remove blocking task (can use multiple times)', collect, [])
    .option('--discovered-from <slug>', 'Add discovered-from relationship')
    .option('--json', 'Output as JSON')
    .action(async (slug: string, options: ChangeTaskOptions) => {
      const { config } = getConfigOrFail();
      const projectSlug = getProjectSlug(config, options.project);
      const client = await getClient(config);

      // Validate that at least one option is provided
      const hasFieldUpdate =
        options.title ||
        options.state ||
        options.priority !== undefined ||
        options.type ||
        options.color ||
        options.content !== undefined ||
        options.parent !== undefined;
      const hasRelationshipUpdate =
        (options.block && options.block.length > 0) ||
        (options.unblock && options.unblock.length > 0) ||
        options.discoveredFrom;

      if (!hasFieldUpdate && !hasRelationshipUpdate) {
        console.error(chalk.red('Error: At least one option must be provided'));
        console.log(
          'Field options: --title, --state, --priority, --type, --color, --content, --parent, --no-parent'
        );
        console.log('Relationship options: --block, --unblock, --discovered-from');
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
          color?: string | null;
          parentTaskId?: string | null;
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

        if (options.color) {
          updates.color = options.color;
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

        // Apply field updates
        if (hasUpdates) {
          await client.updateTask(taskId, updates);
        }

        // Handle content update (separate API call)
        if (options.content !== undefined) {
          const contentFormat = options.contentFormat || 'text';
          await client.updateTaskContent(taskId, options.content, contentFormat);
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

        // Show result
        const task = await client.getTask(taskId);

        // JSON output
        if (options.json) {
          console.log(JSON.stringify(task, null, 2));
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
        if (options.type && task.typeName) {
          console.log(`  Type: ${task.typeName}`);
        }
        if (options.color) {
          console.log(`  Color: ${task.color || 'None'}`);
        }
        if (options.content !== undefined) {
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
        process.exit(1);
      }
    });
}

export const changeCommand = createChangeCommand();
