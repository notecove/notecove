import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { userOption, commentFormatOption } from '../../utils/options.js';
import type { CommentInputFormat } from '../../types.js';
import { readContentFromPath } from '../../utils/content-source.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { MessagePostResultSchema } from '@notecove/shared/schemas';

interface ChannelPostOptions {
  json?: boolean;
  jsonSchema?: boolean;
  content?: string;
  contentFile?: string;
  format?: CommentInputFormat;
  user: string;
}

/**
 * Resolves message content from one of three mutually exclusive sources:
 * positional argument, --content flag, or --content-file flag.
 * Calls process.exit(1) if more than one source is provided.
 * Returns null if no source is provided (caller must handle the missing-content case).
 */
async function resolveContent(
  positionalContent: string | undefined,
  options: Pick<ChannelPostOptions, 'content' | 'contentFile'>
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

export function createPostCommand(): Command {
  return jsonSchemaOption(new Command('post'))
    .description('Post a message to a chat channel')
    .argument('<channel-id>', 'Channel ID')
    .argument('[content]', 'Message content (alternative: --content or --content-file)')
    .option('--content <text>', 'Message content')
    .option('--content-file <path>', 'Read message content from file ("-" for stdin)')
    .addOption(commentFormatOption())
    .addOption(userOption())
    .option('--json', 'Output as JSON')
    .action(
      async (
        channelId: string,
        positionalContent: string | undefined,
        options: ChannelPostOptions
      ) => {
        if (options.jsonSchema) {
          printJsonSchema(MessagePostResultSchema);
          return;
        }

        const { config } = getConfigOrFail();
        const client = await getClient(config);

        try {
          const content = await resolveContent(positionalContent, options); // exits on invalid input
          if (content === null) {
            console.error(chalk.red('Error:'), 'Message content is required');
            process.exit(1);
          }

          const result = await client.postChannelMessage(
            channelId,
            content,
            options.user,
            options.format
          );

          if (options.json) {
            printJson(MessagePostResultSchema, result);
            return;
          }

          if (result.success) {
            console.log(chalk.green('Message posted'));
            console.log(chalk.gray(`Message ID: ${result.messageId}`));
          } else {
            console.error(chalk.red('Failed to post message'));
            process.exit(1);
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error(chalk.red('Failed to post message:'), message);
          process.exit(1);
        }
      }
    );
}

export const postCommand = createPostCommand();
