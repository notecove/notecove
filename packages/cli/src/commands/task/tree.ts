import { Command } from 'commander';
import {
  getConfigOrFail,
  getClient,
  getProjectSlug,
  resolveSlugOrExit,
  coloredDot,
  priorityBars,
} from '../../utils/index.js';
import type { TaskResponse } from '../../types.js';
import type { APIClient } from '../../client/api-client.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { TaskTreeNodeSchema } from '@notecove/shared/schemas';
import chalk from 'chalk';

interface TreeOptions {
  project?: string;
  depth?: number;
  json?: boolean;
  jsonSchema?: boolean;
}

async function fetchTreeRecursive(
  client: APIClient,
  taskId: string,
  currentDepth: number,
  maxDepth: number
): Promise<TaskResponse & { children?: TaskResponse[] }> {
  const task = await client.getTask(taskId);
  if (currentDepth >= maxDepth || !task.childCount || task.childCount === 0) {
    return task;
  }

  const children = await client.getChildTasks(taskId);
  const childrenWithDescendants = await Promise.all(
    children.map((child) => fetchTreeRecursive(client, child.id, currentDepth + 1, maxDepth))
  );

  return { ...task, children: childrenWithDescendants };
}

function renderTree(
  task: TaskResponse & { children?: TaskResponse[] },
  prefix: string,
  isLast: boolean,
  isRoot: boolean
): void {
  const connector = isRoot ? '' : isLast ? '└── ' : '├── ';
  const stateIndicator = coloredDot(task.stateColor);
  const priorityDisplay = priorityBars(task.priority);
  const slug = chalk.cyan(task.slug.short);
  const childInfo =
    task.childCount && task.childCount > 0 && !task.children
      ? chalk.dim(` (+${task.childCount})`)
      : '';

  console.log(
    `${prefix}${connector}${stateIndicator} ${slug} ${priorityDisplay} ${task.title}${childInfo}`
  );

  if (task.children && task.children.length > 0) {
    const childPrefix = isRoot ? '' : prefix + (isLast ? '    ' : '│   ');
    task.children.forEach((child, index) => {
      const childIsLast = index === task.children!.length - 1;
      renderTree(child, childPrefix, childIsLast, false);
    });
  }
}

export const treeCommand = jsonSchemaOption(new Command('tree'))
  .description('Show task hierarchy as a tree')
  .argument('<slug>', 'Root task slug (e.g., NOTE-f94)')
  .option('--project <slug>', 'Project slug prefix')
  .option('--depth <n>', 'Maximum depth to display (default: 5)', parseInt)
  .option('--json', 'Output as JSON')
  .action(async (slug: string, options: TreeOptions) => {
    if (options.jsonSchema) {
      printJsonSchema(TaskTreeNodeSchema);
      return;
    }
    const { config } = getConfigOrFail();
    const client = await getClient(config);
    const projectSlug = getProjectSlug(config, options.project, slug);
    const maxDepth = options.depth || 5;

    try {
      const taskId = await resolveSlugOrExit(client, slug, projectSlug);
      const tree = await fetchTreeRecursive(client, taskId, 0, maxDepth);

      if (options.json) {
        printJson(TaskTreeNodeSchema, tree);
        return;
      }

      console.log('');
      renderTree(tree, '', true, true);
      console.log('');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to display task tree:'), message);
      process.exit(1);
    }
  });
