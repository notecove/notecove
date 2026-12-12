import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { userOption, commentFormatOption, commentFieldsOption } from '../../utils/options.js';
import type { CommentInputFormat } from '../../types.js';
import { readContentFromPath } from '../../utils/content-source.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import {
  CommentThreadListResponseSchema,
  CommentAddResultSchema,
  CommentReplyResultSchema,
  SuccessResultSchema,
} from '@notecove/shared/schemas';
import chalk from 'chalk';

interface NoteCommentsOptions {
  json?: boolean;
  jsonSchema?: boolean;
  fields?: string;
}

interface NoteCommentsAddOptions {
  json?: boolean;
  jsonSchema?: boolean;
  content?: string;
  contentFile?: string;
  markLine?: string;
  markColStart?: string;
  markColEnd?: string;
  markText?: string;
  format?: CommentInputFormat;
  user: string;
}

interface NoteCommentsReplyOptions {
  json?: boolean;
  jsonSchema?: boolean;
  format?: CommentInputFormat;
  user: string;
}

interface MarkParams {
  markLine: number;
  markColStart: number;
  /** 1-indexed, exclusive */
  markColEnd: number;
  markText?: string;
}

/**
 * Resolves comment content from one of three mutually exclusive sources:
 * positional argument, --content flag, or --content-file flag.
 * Calls process.exit(1) if more than one source is provided.
 * Returns null if no source is provided (caller must handle the missing-content case).
 */
async function resolveContent(
  positionalContent: string | undefined,
  options: Pick<NoteCommentsAddOptions, 'content' | 'contentFile'>
): Promise<string | null> {
  const sourcesProvided = [positionalContent, options.content, options.contentFile].filter(
    (v) => v !== undefined
  ).length;

  if (sourcesProvided > 1) {
    console.error(
      chalk.red('Error:'),
      'Specify content from only one source: positional argument, --content, or --content-file'
    );
    process.exit(1);
  }

  if (options.contentFile !== undefined) {
    return readContentFromPath(options.contentFile);
  }
  if (options.content !== undefined) {
    return options.content;
  }
  if (positionalContent !== undefined) {
    return positionalContent;
  }
  return null;
}

/**
 * Parses and validates mark (text-selection anchor) parameters.
 * All three positional params (markLine, markColStart, markColEnd) must be provided together.
 * Calls process.exit(1) if only a subset is supplied.
 * Returns undefined when none are provided.
 */
function resolveMarkParams(
  options: Pick<NoteCommentsAddOptions, 'markLine' | 'markColStart' | 'markColEnd' | 'markText'>
): MarkParams | undefined {
  const markLine = options.markLine !== undefined ? parseInt(options.markLine, 10) : undefined;
  const markColStart =
    options.markColStart !== undefined ? parseInt(options.markColStart, 10) : undefined;
  const markColEnd =
    options.markColEnd !== undefined ? parseInt(options.markColEnd, 10) : undefined;

  const markParamCount = [markLine, markColStart, markColEnd].filter((v) => v !== undefined).length;

  if (markParamCount > 0 && markParamCount < 3) {
    console.error(
      chalk.red('Error:'),
      '--mark-line, --mark-col-start, and --mark-col-end must all be provided together'
    );
    process.exit(1);
  }

  if (markLine !== undefined && markColStart !== undefined && markColEnd !== undefined) {
    return {
      markLine,
      markColStart,
      markColEnd,
      markText: options.markText,
    };
  }
  return undefined;
}

export function createNoteCommentsCommand(): Command {
  const cmd = new Command('comments').description('Manage comments on a note');

  // List comments subcommand
  jsonSchemaOption(
    cmd
      .command('list')
      .description('List comments on a note')
      .argument('<note-id>', 'Note ID (full or prefix)')
      .addOption(commentFieldsOption())
      .option('--json', 'Output as JSON')
  ).action(async (noteId: string, options: NoteCommentsOptions) => {
    if (options.jsonSchema) {
      printJsonSchema(CommentThreadListResponseSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const comments = await client.getNoteComments(noteId, options.fields);

      if (options.json) {
        printJson(CommentThreadListResponseSchema, comments);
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
  jsonSchemaOption(
    cmd
      .command('add')
      .description('Add a comment to a note')
      .argument('<note-id>', 'Note ID (full or prefix)')
      .argument('[content]', 'Comment content (alternative: --content or --content-file)')
      .option('--content <text>', 'Comment content')
      .option('--content-file <path>', 'Read comment content from file ("-" for stdin)')
      .option(
        '--mark-line <n>',
        'Line number (1-indexed) of the text selection to anchor the comment (use `note show --format text` to see correct line numbers)'
      )
      .option('--mark-col-start <n>', 'Start column (1-indexed) of the text selection')
      .option('--mark-col-end <n>', 'End column (1-indexed, exclusive) of the text selection')
      .option('--mark-text <text>', 'Expected text at the selection (validated against document)')
      .addOption(commentFormatOption())
      .addOption(userOption())
      .option('--json', 'Output as JSON')
  ).action(
    async (
      noteId: string,
      positionalContent: string | undefined,
      options: NoteCommentsAddOptions
    ) => {
      if (options.jsonSchema) {
        printJsonSchema(CommentAddResultSchema);
        return;
      }

      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const content = await resolveContent(positionalContent, options); // exits on invalid input
        if (content === null) {
          console.error(chalk.red('Error:'), 'Comment content is required');
          process.exit(1);
        }

        const markParams = resolveMarkParams(options); // exits on invalid input
        const result = await client.createNoteComment(
          noteId,
          content,
          markParams,
          options.user,
          options.format
        );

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
    }
  );

  // Reply to comment subcommand
  jsonSchemaOption(
    cmd
      .command('reply')
      .description('Reply to a comment on a note')
      .argument('<note-id>', 'Note ID (full or prefix)')
      .argument('<thread-id>', 'Comment thread ID to reply to')
      .argument('<content>', 'Reply content')
      .addOption(commentFormatOption())
      .addOption(userOption())
      .option('--json', 'Output as JSON')
  ).action(
    async (
      noteId: string,
      threadId: string,
      content: string,
      options: NoteCommentsReplyOptions
    ) => {
      if (options.jsonSchema) {
        printJsonSchema(CommentReplyResultSchema);
        return;
      }

      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const result = await client.replyToNoteComment(
          noteId,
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

  // Resolve comment thread subcommand
  jsonSchemaOption(
    cmd
      .command('resolve')
      .description('Mark a comment thread as resolved')
      .argument('<note-id>', 'Note ID (full or prefix)')
      .argument('<thread-id>', 'Comment thread ID to resolve')
      .option('--json', 'Output as JSON')
  ).action(async (noteId: string, threadId: string, options: NoteCommentsOptions) => {
    if (options.jsonSchema) {
      printJsonSchema(SuccessResultSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const result = await client.resolveNoteComment(noteId, threadId);

      if (options.json) {
        printJson(SuccessResultSchema, result);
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
  jsonSchemaOption(
    cmd
      .command('reopen')
      .description('Reopen a resolved comment thread')
      .argument('<note-id>', 'Note ID (full or prefix)')
      .argument('<thread-id>', 'Comment thread ID to reopen')
      .option('--json', 'Output as JSON')
  ).action(async (noteId: string, threadId: string, options: NoteCommentsOptions) => {
    if (options.jsonSchema) {
      printJsonSchema(SuccessResultSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const result = await client.reopenNoteComment(noteId, threadId);

      if (options.json) {
        printJson(SuccessResultSchema, result);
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

  return cmd;
}

// Singleton for runtime use
export const noteCommentsCommand = createNoteCommentsCommand();
