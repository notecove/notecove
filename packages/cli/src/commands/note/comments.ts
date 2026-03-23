import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

interface NoteCommentsOptions {
  json?: boolean;
}

interface ResolveCommentOptions {
  json?: boolean;
}

export const noteCommentsCommand = new Command('comments').description('Manage comments on a note');

// List comments subcommand
noteCommentsCommand
  .command('list')
  .description('List comments on a note')
  .argument('<note-id>', 'Note ID (full or prefix)')
  .option('--json', 'Output as JSON')
  .action(async (noteId: string, options: NoteCommentsOptions) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const comments = await client.getNoteComments(noteId);

      if (options.json) {
        console.log(JSON.stringify(comments, null, 2));
        return;
      }

      if (comments.length === 0) {
        console.log(chalk.yellow('No comments found'));
        return;
      }

      console.log(chalk.bold(`\nComments on note ${chalk.cyan(noteId)} (${comments.length}):\n`));

      for (const thread of comments) {
        const resolvedLabel = thread.resolved ? chalk.green('[Resolved]') : '';
        const date = new Date(thread.created).toLocaleString();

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
noteCommentsCommand
  .command('add')
  .description('Add a comment to a note')
  .argument('<note-id>', 'Note ID (full or prefix)')
  .argument('<content>', 'Comment content')
  .option('--json', 'Output as JSON')
  .action(async (noteId: string, content: string, options: NoteCommentsOptions) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const result = await client.createNoteComment(noteId, content);

      if (options.json) {
        console.log(JSON.stringify(result, null, 2));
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
noteCommentsCommand
  .command('reply')
  .description('Reply to a comment on a note')
  .argument('<note-id>', 'Note ID (full or prefix)')
  .argument('<thread-id>', 'Comment thread ID to reply to')
  .argument('<content>', 'Reply content')
  .option('--json', 'Output as JSON')
  .action(
    async (noteId: string, threadId: string, content: string, options: NoteCommentsOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const result = await client.replyToNoteComment(noteId, threadId, content);

        if (options.json) {
          console.log(JSON.stringify(result, null, 2));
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

// Resolve comment thread subcommand
noteCommentsCommand
  .command('resolve')
  .description('Mark a comment thread as resolved')
  .argument('<note-id>', 'Note ID (full or prefix)')
  .argument('<thread-id>', 'Comment thread ID to resolve')
  .option('--json', 'Output as JSON')
  .action(async (noteId: string, threadId: string, options: ResolveCommentOptions) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const result = await client.resolveNoteComment(noteId, threadId);

      if (options.json) {
        console.log(JSON.stringify(result, null, 2));
        return;
      }

      if (result.success) {
        console.log(chalk.green('Thread resolved'));
      } else {
        console.error(chalk.red('Failed to resolve thread'));
        process.exit(1);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to resolve thread:'), message);
      process.exit(1);
    }
  });

// Reopen comment thread subcommand
noteCommentsCommand
  .command('reopen')
  .description('Reopen a resolved comment thread')
  .argument('<note-id>', 'Note ID (full or prefix)')
  .argument('<thread-id>', 'Comment thread ID to reopen')
  .option('--json', 'Output as JSON')
  .action(async (noteId: string, threadId: string, options: ResolveCommentOptions) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const result = await client.reopenNoteComment(noteId, threadId);

      if (options.json) {
        console.log(JSON.stringify(result, null, 2));
        return;
      }

      if (result.success) {
        console.log(chalk.green('Thread reopened'));
      } else {
        console.error(chalk.red('Failed to reopen thread'));
        process.exit(1);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to reopen thread:'), message);
      process.exit(1);
    }
  });
