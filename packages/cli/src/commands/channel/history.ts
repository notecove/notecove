import { Command } from 'commander';
import { createTwoFilesPatch } from 'diff';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import {
  HistorySessionListResponseSchema,
  HistoryTagListResponseSchema,
  HistoryDiffResponseSchema,
} from '@notecove/shared/schemas';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';

/**
 * Parse a timestamp option value:
 *   - Pure digits → number (ms epoch)
 *   - Valid ISO 8601 string → pass through as string (server resolves it)
 *   - Anything else → pass through as string (treated as a tag name at call time)
 */
function parseTimestampOption(val: string): number | string {
  if (/^\d+$/.test(val)) return parseInt(val, 10);
  return val;
}

type TagRecord = { id: string; name: string; createdAt: number; historyTimestamp?: number };

/**
 * Resolve a --from/--to value to a concrete timestamp or ISO string.
 * Numbers and ISO strings are passed through; everything else is resolved
 * as a tag name against the channel's revision tags.
 */
async function resolveTimestampOrTag(
  value: number | string,
  getTags: () => Promise<TagRecord[]>
): Promise<number | string> {
  if (typeof value === 'number') return value;
  if (!isNaN(Date.parse(value))) return value;
  // Tag name lookup
  const tags = await getTags();
  const matches = tags.filter((t) => t.name === value);
  if (matches.length === 0)
    throw Object.assign(new Error(`No tag found with name "${value}"`), {
      isTagError: true,
      kind: 'not-found',
      tagName: value,
    });
  if (matches.length > 1)
    throw Object.assign(new Error(`ambiguous: ${matches.length} tags named "${value}"`), {
      isTagError: true,
      kind: 'ambiguous',
      tagName: value,
    });
  return matches[0].historyTimestamp ?? matches[0].createdAt;
}

/**
 * Factory: creates a fresh Command instance each call.
 * Commander Command objects are stateful — option values persist across
 * parseAsync calls on the same instance. Using a factory ensures test
 * isolation when tests share the module.
 *
 * Scope (gh#131 Phase 2): list/diff/tag add/list/remove only. restore and
 * duplicate were dropped for channels (user decision, asked via
 * AskUserQuestion): a live multi-party chat channel's concurrent writes make
 * a CRDT-level revert or point-in-time clone materially riskier than for a
 * single-author note/task, so neither is implemented for this pass.
 */
export function createChannelHistoryCommand(): Command {
  const historyCommand = new Command('history').description(
    'View and manage chat channel edit history'
  );

  // ---------------------------------------------------------------------------
  // list
  // ---------------------------------------------------------------------------

  jsonSchemaOption(
    historyCommand
      .command('list')
      .description('List editing sessions for a channel')
      .argument('<channel-id>', 'Channel ID')
      .option('--json', 'Output as JSON')
  ).action(async (channelId: string, options: { json?: boolean; jsonSchema?: boolean }) => {
    if (options.jsonSchema) {
      printJsonSchema(HistorySessionListResponseSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    const sessions = await client.getChannelHistorySessions(channelId);

    if (options.json) {
      printJson(HistorySessionListResponseSchema, sessions);
      return;
    }

    if (sessions.length === 0) {
      console.log(chalk.yellow('No history found for this channel'));
      return;
    }

    console.log(
      chalk.bold(`\nHistory for channel ${chalk.cyan(channelId)} (${sessions.length} sessions):\n`)
    );

    for (const session of sessions) {
      const start = new Date(session.startTime).toLocaleString();
      const end = new Date(session.endTime).toLocaleString();
      const tagNames = session.tags.map((t: { name: string }) => t.name).join(', ');

      console.log(chalk.gray(`Session: ${session.id}`));
      console.log(`  ${start} – ${end}`);
      console.log(`  ${session.updateCount} updates · ${session.instanceIds.join(', ')}`);
      if (tagNames) {
        console.log(`  ${chalk.cyan('Tags: ' + tagNames)}`);
      }
      console.log();
    }
  });

  // ---------------------------------------------------------------------------
  // diff
  // ---------------------------------------------------------------------------

  jsonSchemaOption(
    historyCommand
      .command('diff')
      .description('Show diff between two history points')
      .argument('<channel-id>', 'Channel ID')
      .requiredOption(
        '--from <timestamp>',
        'Starting timestamp (ms epoch or ISO 8601)',
        parseTimestampOption
      )
      .requiredOption(
        '--to <timestamp>',
        'Ending timestamp (ms epoch or ISO 8601)',
        parseTimestampOption
      )
      .option('--json', 'Output as JSON')
  ).action(
    async (
      channelId: string,
      options: {
        from: number | string;
        to: number | string;
        json?: boolean;
        jsonSchema?: boolean;
      }
    ) => {
      if (options.jsonSchema) {
        printJsonSchema(HistoryDiffResponseSchema);
        return;
      }

      const { config } = getConfigOrFail();
      const client = await getClient(config);

      let tagsCache: TagRecord[] | undefined;
      const getTags = async (): Promise<TagRecord[]> => {
        if (!tagsCache) tagsCache = await client.getChannelHistoryTags(channelId);
        return tagsCache;
      };

      let fromTs: number | string;
      let toTs: number | string;
      try {
        [fromTs, toTs] = await Promise.all([
          resolveTimestampOrTag(options.from, getTags),
          resolveTimestampOrTag(options.to, getTags),
        ]);
      } catch (err) {
        const e = err as Error & { isTagError?: boolean };
        if (e.isTagError) {
          console.error(chalk.red(e.message));
          process.exit(1);
        }
        throw err;
      }

      const diff = await client.getChannelHistoryDiff(channelId, fromTs, toTs);

      if (options.json) {
        printJson(HistoryDiffResponseSchema, diff);
        return;
      }

      const fromLabel = String(options.from);
      const toLabel = String(options.to);
      const patch = createTwoFilesPatch(
        `channel/${channelId}`,
        `channel/${channelId}`,
        diff.markdownA,
        diff.markdownB,
        fromLabel,
        toLabel
      );
      console.log(patch);
    }
  );

  // ---------------------------------------------------------------------------
  // tag
  // ---------------------------------------------------------------------------

  const tagCommand = new Command('tag').description('Manage revision tags on a channel');
  historyCommand.addCommand(tagCommand);

  // tag list
  jsonSchemaOption(
    tagCommand
      .command('list')
      .description('List revision tags on a channel')
      .argument('<channel-id>', 'Channel ID')
      .option('--json', 'Output as JSON')
  ).action(async (channelId: string, options: { json?: boolean; jsonSchema?: boolean }) => {
    if (options.jsonSchema) {
      printJsonSchema(HistoryTagListResponseSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    const tags = await client.getChannelHistoryTags(channelId);

    if (options.json) {
      printJson(HistoryTagListResponseSchema, tags);
      return;
    }

    if (tags.length === 0) {
      console.log(chalk.yellow('No tags found for this channel'));
      return;
    }

    console.log(chalk.bold(`\nTags for channel ${chalk.cyan(channelId)}:\n`));
    for (const tag of tags) {
      const date = new Date(tag.createdAt).toLocaleString();
      console.log(`  ${chalk.cyan(tag.id)}  ${chalk.bold(tag.name)}  ${chalk.gray(date)}`);
    }
  });

  // tag add
  tagCommand
    .command('add')
    .description('Add a revision tag')
    .argument('<channel-id>', 'Channel ID')
    .argument('<name>', 'Tag name')
    .option('--at <timestamp>', 'Timestamp to tag (ms epoch or ISO 8601)', parseTimestampOption)
    .action(async (channelId: string, name: string, options: { at?: number | string }) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      const tag =
        options.at !== undefined
          ? await client.addChannelHistoryTag(channelId, name, options.at)
          : await client.addChannelHistoryTag(channelId, name);
      console.log(chalk.green(`Added tag: ${tag.id}  "${tag.name}"`));
    });

  // tag remove
  tagCommand
    .command('remove')
    .description('Remove a revision tag')
    .argument('[channel-id]', 'Channel ID')
    .argument('[tag-id]', 'Tag ID (mutually exclusive with --name)')
    .option('--name <name>', 'Remove tag by name (errors if ambiguous)')
    .action(
      async (
        channelId: string | undefined,
        tagId: string | undefined,
        options: { name?: string }
      ) => {
        if (!channelId) {
          console.error(chalk.red('Error: channel-id is required'));
          process.exit(1);
        }
        if (!tagId && !options.name) {
          console.error(chalk.red('Error: either tag-id or --name is required'));
          process.exit(1);
        }

        const { config } = getConfigOrFail();
        const client = await getClient(config);

        let resolvedTagId: string;
        if (options.name) {
          const tags = await client.getChannelHistoryTags(channelId);
          const matches = tags.filter((t: { name: string }) => t.name === options.name);
          if (matches.length === 0) {
            console.error(chalk.red(`No tag found with name "${options.name}"`));
            process.exit(1);
          }
          if (matches.length > 1) {
            console.error(
              chalk.red(
                `ambiguous: ${matches.length} tags named "${options.name}". Use tag-id to specify.`
              )
            );
            process.exit(1);
          }
          resolvedTagId = (matches[0] as { id: string }).id;
        } else {
          resolvedTagId = tagId!;
        }

        await client.removeChannelHistoryTag(channelId, resolvedTagId);
        console.log(chalk.green(`Removed tag ${resolvedTagId}`));
      }
    );

  return historyCommand;
}
