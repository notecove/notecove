import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

interface CommentsOptions {
  json?: boolean;
}

export const commentsCommand = new Command('comments')
  .description('List comments on a task')
  .argument('<slug>', 'Task slug (e.g., ABC-123)')
  .option('--json', 'Output as JSON')
  .action(async (slug: string, options: CommentsOptions) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      // Get the task first to find its ID
      const tasks = await client.listTasks({
        projectSlugPrefix: config.projectSlugPrefix,
        limit: 1000,
      });

      const task = tasks.find((t) => t.slug.short === slug || t.slug.full === slug);

      if (!task) {
        console.error(chalk.red(`Task not found: ${slug}`));
        process.exit(1);
      }

      // Get comments for the task
      const comments = await client.getTaskComments(task.id);

      if (options.json) {
        console.log(JSON.stringify(comments, null, 2));
        return;
      }

      if (comments.length === 0) {
        console.log(chalk.yellow('No comments found'));
        return;
      }

      console.log(
        chalk.bold(`\nComments on ${chalk.cyan(task.slug.short)} (${comments.length}):\n`)
      );

      for (const thread of comments) {
        const resolvedLabel = thread.resolved ? chalk.green('[Resolved]') : '';
        const date = new Date(thread.created).toLocaleString();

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
