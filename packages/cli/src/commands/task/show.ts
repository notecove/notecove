import { Command } from 'commander';
import {
  getConfigOrFail,
  getClient,
  getProjectSlug,
  resolveSlugOrExit,
} from '../../utils/index.js';
import type { ShowTaskOptions, TaskResponse, CommentThreadResponse } from '../../types.js';
import { TASK_SHOW_FORMAT } from '../../utils/json-format.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { TaskShowResponseSchema } from '@notecove/shared/schemas';
import chalk from 'chalk';

type ContentFormat = 'text' | 'markdown' | 'json' | 'markdown-with-comments';

export const showCommand = jsonSchemaOption(new Command('show'))
  .description('Show task details')
  .argument('[slug]', 'Task slug (e.g., ABC-123) or ID')
  .option('--json', 'Output as JSON')
  .option('--json-format', 'Describe the --json output schema and exit')
  .option('--project <slug>', 'Project slug prefix')
  .option(
    '--format <format>',
    'Content format: text (plain), markdown (with formatting), json (raw structure), markdown-with-comments (markdown + comment threads in one call) (default: markdown)'
  )
  .option('--timestamp <timestamp>', 'View task at a historical point (ms epoch or ISO 8601)')
  .option('--tag <name>', 'View task at the state captured by a named revision tag')
  .action(
    async (
      slug: string | undefined,
      options: ShowTaskOptions & {
        format?: string;
        project?: string;
        jsonFormat?: boolean;
        jsonSchema?: boolean;
        timestamp?: string;
        tag?: string;
      }
    ) => {
      if (options.jsonFormat) {
        console.log(TASK_SHOW_FORMAT);
        return;
      }
      if (options.jsonSchema) {
        printJsonSchema(TaskShowResponseSchema);
        return;
      }
      if (!slug) {
        console.error("error: missing required argument 'slug'");
        process.exit(1);
      }
      // An explicit --format is always honored. Only when --format was omitted
      // does bare --json fall back to requesting json format (to get contentJson).
      const contentFormat: ContentFormat =
        (options.format as ContentFormat | undefined) ?? (options.json ? 'json' : 'markdown');
      const { config } = getConfigOrFail();
      const projectSlug = getProjectSlug(config, options.project, slug);
      const client = await getClient(config);

      try {
        // Resolve slug to task ID
        const taskId = await resolveSlugOrExit(client, slug, projectSlug);

        // Resolve historical timestamp from --timestamp or --tag
        let historicalTimestamp: number | string | undefined;
        if (options.timestamp !== undefined) {
          historicalTimestamp = options.timestamp;
        } else if (options.tag !== undefined) {
          const tags = await client.getTaskHistoryTags(taskId);
          const matches = (
            tags as Array<{
              id: string;
              name: string;
              createdAt: number;
              historyTimestamp?: number;
            }>
          ).filter((t) => t.name === options.tag);
          if (matches.length === 0) {
            console.error(chalk.red(`No tag found with name "${options.tag}"`));
            process.exit(1);
          }
          if (matches.length > 1) {
            console.error(
              chalk.red(
                `ambiguous: ${matches.length} tags named "${options.tag}". Use --timestamp to specify.`
              )
            );
            process.exit(1);
          }
          historicalTimestamp = matches[0].historyTimestamp ?? matches[0].createdAt;
        }

        const task = historicalTimestamp
          ? await client.getTask(taskId, contentFormat, historicalTimestamp, true)
          : await client.getTask(taskId, contentFormat, undefined, true);

        if (options.json) {
          // Fetch all related data for JSON output
          interface TaskWithRelations extends TaskResponse {
            parent?: TaskResponse | null;
            children?: TaskResponse[];
            blockers?: TaskResponse[];
            discoveredFrom?: TaskResponse[];
            comments?: CommentThreadResponse[];
          }
          const jsonOutput: TaskWithRelations = { ...task };

          // Strip redundant description only when the requested content format is
          // actually json (contentJson is the intended payload in that case).
          if (contentFormat === 'json' && jsonOutput.contentJson !== undefined) {
            delete jsonOutput.description;
          }

          // Fetch parent if exists
          if (task.parentTaskId) {
            jsonOutput.parent = await client.getTask(task.parentTaskId);
          }

          // Fetch children if any
          if (task.childCount && task.childCount > 0) {
            jsonOutput.children = await client.getChildTasks(taskId);
          }

          // Fetch blockers if any
          if (task.blockerCount && task.blockerCount > 0) {
            jsonOutput.blockers = await client.getBlockingTasks(taskId);
          }

          // Fetch discovered-from if any
          if (task.discoveredFromCount && task.discoveredFromCount > 0) {
            jsonOutput.discoveredFrom = await client.getDiscoveredFromTasks(taskId);
          }

          // Always fetch comments
          jsonOutput.comments = await client.getTaskComments(taskId);

          printJson(TaskShowResponseSchema, jsonOutput);
          return;
        }

        const taskWithMeta = task as TaskResponse & { historicalAt?: number };
        if (taskWithMeta.historicalAt !== undefined) {
          console.log(
            chalk.yellow(
              `\n[Viewing historical state at ${new Date(taskWithMeta.historicalAt).toLocaleString()}]\n`
            )
          );
        }

        console.log(chalk.bold(`\n${task.title}\n`));
        console.log(chalk.dim(`Slug: ${task.slug.full}`));
        console.log('');
        console.log(`State:    ${task.stateName || 'Unknown'}`);
        if (task.priority) {
          console.log(`Priority: P${task.priority}`);
        }
        if (task.typeNames && task.typeNames.length > 0) {
          console.log(`Type:     ${task.typeNames.join(', ')}`);
        }
        if (task.assigneeId) {
          console.log(`Assignee: ${task.assigneeId}`);
        }
        console.log(`Project:  ${task.projectSlugPrefix || 'Unknown'}`);
        console.log('');
        console.log(`Created:  ${new Date(task.created).toLocaleString()}`);
        console.log(`Modified: ${new Date(task.modified).toLocaleString()}`);

        // Show parent if exists
        if (task.parentTaskId) {
          console.log('');
          const parent = await client.getTask(task.parentTaskId);
          console.log(chalk.bold('Parent:'));
          console.log(`  ${chalk.cyan(parent.slug.full)} - ${parent.title}`);
        }

        // Show children if any
        if (task.childCount && task.childCount > 0) {
          console.log('');
          console.log(chalk.bold(`Subtasks (${task.childCount}):`));
          const children = await client.getChildTasks(taskId);
          for (const child of children) {
            const stateLabel = child.stateName ? chalk.gray(` [${child.stateName}]`) : '';
            console.log(`  ${chalk.cyan(child.slug.full)} - ${child.title}${stateLabel}`);
          }
        }

        // Show blockers if any
        if (task.blockerCount && task.blockerCount > 0) {
          console.log('');
          console.log(chalk.bold(`Blocked by (${task.blockerCount}):`));
          const blockers = await client.getBlockingTasks(taskId);
          for (const blocker of blockers) {
            // Check if blocker is in a terminal state
            const isComplete =
              blocker.stateName?.toLowerCase().includes('done') ||
              blocker.stateName?.toLowerCase().includes('complete');
            const status = isComplete ? chalk.green('✓') : chalk.yellow('○');
            console.log(`  ${status} ${chalk.cyan(blocker.slug.full)} - ${blocker.title}`);
          }
        }

        // Show discovered-from if any
        if (task.discoveredFromCount && task.discoveredFromCount > 0) {
          console.log('');
          console.log(chalk.bold(`Discovered from (${task.discoveredFromCount}):`));
          const discoveredFrom = await client.getDiscoveredFromTasks(taskId);
          for (const source of discoveredFrom) {
            const stateLabel = source.stateName ? chalk.gray(` [${source.stateName}]`) : '';
            console.log(`  ${chalk.cyan(source.slug.full)} - ${source.title}${stateLabel}`);
          }
        }

        // Show content based on format
        if (contentFormat === 'json' && task.contentJson) {
          console.log('');
          console.log(chalk.bold('Content (JSON):'));
          console.log(JSON.stringify(task.contentJson, null, 2));
        } else if (task.description) {
          console.log('');
          console.log(chalk.bold('Description:'));
          console.log(task.description);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to get task:'), message);
        process.exit(1);
      }
    }
  );
