import { Command, Option } from 'commander';
import {
  getConfigOrFail,
  getClient,
  getProjectSlug,
  resolveSlugOrExit,
} from '../../utils/index.js';
import { userOption, commentFormatOption, commentFieldsOption } from '../../utils/options.js';
import type { CommentInputFormat } from '../../types.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import {
  CommentThreadListResponseSchema,
  CommentAddResultSchema,
  CommentReplyResultSchema,
} from '@notecove/shared/schemas';
import chalk from 'chalk';

interface ListCommentsOptions {
  project?: string;
  json?: boolean;
  jsonSchema?: boolean;
  fields?: string;
}

interface AddCommentOptions {
  json?: boolean;
  jsonSchema?: boolean;
  format?: CommentInputFormat;
  user: string;
}

interface ReplyCommentOptions {
  json?: boolean;
  jsonSchema?: boolean;
  format?: CommentInputFormat;
  user: string;
}

export function createTaskCommentsCommand(): Command {
  const cmd = new Command('comments').description('Manage comments on a task');

  // List comments subcommand
  jsonSchemaOption(
    cmd
      .command('list')
      .description('List comments on a task')
      .argument('<slug>', 'Task slug (e.g., PROJ-8gv) or ID')
      .option('--project <slug>', 'Project slug prefix')
      .addOption(commentFieldsOption())
      .option('--json', 'Output as JSON')
  ).action(async (slug: string, options: ListCommentsOptions) => {
    if (options.jsonSchema) {
      printJsonSchema(CommentThreadListResponseSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const projectSlug = getProjectSlug(config, options.project, slug);
    const client = await getClient(config);

    try {
      // Resolve slug to task ID
      const taskId = await resolveSlugOrExit(client, slug, projectSlug);
      const task = await client.getTask(taskId);

      // Get comments for the task
      const comments = await client.getTaskComments(task.id, options.fields);

      if (options.json) {
        printJson(CommentThreadListResponseSchema, comments);
        return;
      }

      if (comments.length === 0) {
        console.log(chalk.yellow('No comments found'));
        return;
      }

      console.log(
        chalk.bold(`\nComments on ${chalk.cyan(task.slug.full)} (${comments.length}):\n`)
      );

      for (const thread of comments) {
        const resolvedLabel = thread.resolved ? chalk.green('[Resolved]') : '';
        const date = new Date(thread.created).toLocaleString();

        // Show thread ID for replying
        console.log(chalk.gray(`Thread ID: ${thread.id}`));
        console.log(
          chalk.bold(`${thread.authorName}`) +
            chalk.gray(` (@${thread.authorHandle})`) +
            ` ${resolvedLabel}`
        );
        console.log(chalk.gray(`  ${date}`));

        if (thread.originalText) {
          console.log(chalk.gray(`  Re: "${thread.originalText}"`));
        }

        console.log(`  ${thread.content}`);

        // Show replies
        if (thread.replies && thread.replies.length > 0) {
          for (const reply of thread.replies) {
            const replyDate = new Date(reply.created).toLocaleString();
            console.log();
            console.log(
              chalk.gray('  ↳ ') +
                chalk.bold(reply.authorName) +
                chalk.gray(` (@${reply.authorHandle})`)
            );
            console.log(chalk.gray(`    ${replyDate}`));
            console.log(`    ${reply.content}`);
          }
        }

        console.log();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to get comments:'), message);
      process.exit(1);
    }
  });

  // Add comment subcommand
  jsonSchemaOption(
    cmd
      .command('add')
      .description('Add a comment to a task')
      .argument('<slug>', 'Full task slug with project prefix (e.g., PROJ-8gv)')
      .argument('<content>', 'Comment content')
      .addOption(commentFormatOption())
      .addOption(userOption())
      .addOption(new Option('--project <slug>').hideHelp()) // parsed by commander but NOT forwarded to action — value deliberately discarded
      .option('--json', 'Output as JSON')
  ).action(async (slug: string, content: string, options: AddCommentOptions) => {
    if (options.jsonSchema) {
      printJsonSchema(CommentAddResultSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const projectSlug = getProjectSlug(config, undefined, slug);

    if (!projectSlug) {
      console.error(
        chalk.red('Error:'),
        'Could not determine project — provide a full slug with project prefix (e.g., PROJ-8gv)'
      );
      process.exit(1);
      return;
    }

    const client = await getClient(config);

    try {
      // Resolve slug to task ID
      const taskId = await resolveSlugOrExit(client, slug, projectSlug);

      // Create the comment
      const result = await client.createComment(taskId, content, options.user, options.format);

      if (options.json) {
        printJson(CommentAddResultSchema, result);
        return;
      }

      if (result.success) {
        console.log(chalk.green('Comment added successfully'));
        console.log(chalk.gray(`Thread ID: ${result.threadId}`));
      } else {
        console.error(chalk.red('Failed to add comment'));
        process.exit(1);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to add comment:'), message);
      process.exit(1);
    }
  });

  // Reply to comment subcommand
  jsonSchemaOption(
    cmd
      .command('reply')
      .description('Reply to a comment on a task')
      .argument('<slug>', 'Full task slug with project prefix (e.g., PROJ-8gv)')
      .argument('<thread-id>', 'Comment thread ID to reply to')
      .argument('<content>', 'Reply content')
      .addOption(commentFormatOption())
      .addOption(userOption())
      .addOption(new Option('--project <slug>').hideHelp()) // parsed by commander but NOT forwarded to action — value deliberately discarded
      .option('--json', 'Output as JSON')
  ).action(
    async (slug: string, threadId: string, content: string, options: ReplyCommentOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(CommentReplyResultSchema);
        return;
      }

      const { config } = getConfigOrFail();
      const projectSlug = getProjectSlug(config, undefined, slug);

      if (!projectSlug) {
        console.error(
          chalk.red('Error:'),
          'Could not determine project — provide a full slug with project prefix (e.g., PROJ-8gv)'
        );
        process.exit(1);
        return;
      }

      const client = await getClient(config);

      try {
        // Resolve slug to task ID
        const taskId = await resolveSlugOrExit(client, slug, projectSlug);

        // Create the reply
        const result = await client.replyToComment(
          taskId,
          threadId,
          content,
          options.user,
          options.format
        );

        if (options.json) {
          printJson(CommentReplyResultSchema, result);
          return;
        }

        if (result.success) {
          console.log(chalk.green('Reply added successfully'));
          console.log(chalk.gray(`Reply ID: ${result.replyId}`));
        } else {
          console.error(chalk.red('Failed to add reply'));
          process.exit(1);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to add reply:'), message);
        process.exit(1);
      }
    }
  );

  return cmd;
}

// Singleton for runtime use
export const commentsCommand = createTaskCommentsCommand();
