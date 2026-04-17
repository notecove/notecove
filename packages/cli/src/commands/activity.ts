import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../utils/index.js';

function formatActivityEvent(event: Record<string, unknown>): void {
  const type = typeof event['type'] === 'string' ? event['type'] : '(unknown)';
  const source = typeof event['source'] === 'string' ? event['source'] : '';
  const item = event['item'] as { type?: string; id?: string; slug?: string } | undefined;
  const ts = typeof event['timestamp'] === 'string' ? event['timestamp'] : '';

  const typeLabel = chalk.bold(type);
  const sourceLabel = source === 'sync' ? chalk.yellow('sync') : chalk.green('local');
  const itemParts: string[] = [];
  if (item?.type) itemParts.push(item.type);
  if (item?.slug) itemParts.push(item.slug);
  else if (item?.id) itemParts.push(item.id);
  const itemLabel = itemParts.length > 0 ? chalk.dim(itemParts.join('/')) : '';

  console.log(`${typeLabel} ${sourceLabel} ${itemLabel} ${chalk.dim(ts)}`);

  const payload = event['payload'];
  if (payload && typeof payload === 'object' && Object.keys(payload).length > 0) {
    console.log(chalk.dim('  ' + JSON.stringify(payload)));
  }
}

function parseDuration(value: string): number {
  const match = /^(\d+)(d|h|m|s)?$/.exec(value.trim());
  if (!match) {
    throw new Error(`Invalid duration "${value}". Use a number (ms) or suffix: 1d, 12h, 30m, 60s`);
  }
  const n = parseInt(match[1], 10);
  switch (match[2]) {
    case 'd':
      return n * 24 * 60 * 60 * 1000;
    case 'h':
      return n * 60 * 60 * 1000;
    case 'm':
      return n * 60 * 1000;
    case 's':
      return n * 1000;
    default:
      return n;
  }
}

function createActivitySearchCommand(): Command {
  return new Command('search')
    .description('Search the persisted activity log.')
    .option('--limit <n>', 'Maximum number of events to return (default: 100)', parseInt)
    .option('--type <eventType>', 'Exact event type to filter (e.g. note.opened)')
    .option('--type-pattern <pattern>', 'Domain wildcard pattern (e.g. task.*)')
    .option('--item-type <type>', 'Filter by item type: note or task')
    .option('--item-id <id>', 'Filter by specific item ID')
    .option(
      '--since <duration>',
      'Only show events newer than this (e.g. 7d, 24h, 30m, or ms timestamp)'
    )
    .option('--source <source>', 'Filter by source: local or sync')
    .option('--json', 'Output raw JSON per line')
    .action(
      async (options: {
        limit?: number;
        type?: string;
        typePattern?: string;
        itemType?: string;
        itemId?: string;
        since?: string;
        source?: string;
        json?: boolean;
      }) => {
        const { config } = getConfigOrFail();
        const client = await getClient(config);

        let sinceMs: number | undefined;
        if (options.since !== undefined) {
          const n = Number(options.since);
          if (!isNaN(n) && String(n) === options.since) {
            sinceMs = n;
          } else {
            try {
              sinceMs = Date.now() - parseDuration(options.since);
            } catch (err: unknown) {
              const msg = err instanceof Error ? err.message : String(err);
              console.error(chalk.red(`Error: ${msg}`));
              process.exit(1);
            }
          }
        }

        try {
          const result = await client.searchActivityLog({
            limit: options.limit,
            type: options.type,
            typePattern: options.typePattern,
            itemType: options.itemType,
            itemId: options.itemId,
            since: sinceMs,
            source: options.source as 'local' | 'sync' | undefined,
          });

          if (result.events.length === 0) {
            console.log(chalk.dim('No events found.'));
            return;
          }

          for (const event of result.events) {
            if (options.json) {
              console.log(JSON.stringify(event));
            } else {
              formatActivityEvent(event);
            }
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error(chalk.red(`Error: ${msg}`));
          process.exit(1);
        }
      }
    );
}

function createActivityTailCommand(): Command {
  return new Command('tail')
    .description(
      'Stream live activity events (note.opened, task.created, etc.). Press Ctrl+C to stop.\n\n' +
        'Reuses the /cli/events SSE stream filtered to activity event types.'
    )
    .option(
      '--types <patterns>',
      'Comma-separated event type patterns (default: note.*,task.*)',
      'note.*,task.*'
    )
    .option('--json', 'Output raw JSON per line')
    .action(async (options: { types: string; json?: boolean }) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      const controller = new AbortController();
      process.once('SIGINT', () => controller.abort());

      try {
        await client.streamEvents(
          { types: options.types },
          (frame) => {
            try {
              const parsed = JSON.parse(frame.data) as Record<string, unknown>;
              if (options.json) {
                console.log(JSON.stringify(parsed));
              } else {
                formatActivityEvent(parsed);
              }
            } catch {
              /* ignore malformed frames */
            }
          },
          controller.signal
        );
      } catch (err: unknown) {
        if (controller.signal.aborted) return;
        const msg = err instanceof Error ? err.message : String(err);
        console.error(chalk.red(`Error: ${msg}`));
        process.exit(1);
      }
    });
}

function createActivityStatsCommand(): Command {
  return new Command('stats').description('Show activity log statistics.').action(async () => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const stats = await client.getActivityLogStats();

      console.log(`Total events: ${chalk.bold(String(stats.totalCount))}`);

      if (stats.oldestTimestampMs !== null) {
        console.log(`Oldest: ${chalk.dim(new Date(stats.oldestTimestampMs).toISOString())}`);
      }
      if (stats.newestTimestampMs !== null) {
        console.log(`Newest: ${chalk.dim(new Date(stats.newestTimestampMs).toISOString())}`);
      }

      if (Object.keys(stats.byType).length > 0) {
        console.log('\nBy type:');
        const sorted = Object.entries(stats.byType).sort(([, a], [, b]) => b - a);
        for (const [type, count] of sorted) {
          console.log(`  ${chalk.bold(type)}: ${count}`);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(chalk.red(`Error: ${msg}`));
      process.exit(1);
    }
  });
}

function createActivityPurgeCommand(): Command {
  return new Command('purge')
    .description('Delete activity log events older than a given age.')
    .requiredOption(
      '--before <duration>',
      'Delete events older than this (e.g. 30d, 90d, 1h, or ms timestamp)'
    )
    .option('--yes', 'Skip confirmation prompt')
    .action(async (options: { before: string; yes?: boolean }) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      let beforeMs: number;
      const n = Number(options.before);
      if (!isNaN(n) && String(n) === options.before) {
        beforeMs = n;
      } else {
        try {
          beforeMs = Date.now() - parseDuration(options.before);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error(chalk.red(`Error: ${msg}`));
          process.exit(1);
          return;
        }
      }

      if (!options.yes) {
        const cutoff = new Date(beforeMs).toISOString();
        process.stdout.write(chalk.yellow(`Purge activity log events before ${cutoff}? [y/N] `));
        const answer = await new Promise<string>((resolve) => {
          process.stdin.once('data', (chunk) => resolve(String(chunk).trim()));
        });
        if (answer.toLowerCase() !== 'y') {
          console.log('Aborted.');
          return;
        }
      }

      try {
        const result = await client.purgeActivityLog(beforeMs);
        console.log(`Deleted ${chalk.bold(String(result.deleted))} event(s).`);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(chalk.red(`Error: ${msg}`));
        process.exit(1);
      }
    });
}

export function createActivityCommand(): Command {
  const cmd = new Command('activity').description(
    'Query, stream, and manage the persisted activity log.'
  );

  cmd.addCommand(createActivitySearchCommand());
  cmd.addCommand(createActivityTailCommand());
  cmd.addCommand(createActivityStatsCommand());
  cmd.addCommand(createActivityPurgeCommand());

  return cmd;
}

export const activityCommand = createActivityCommand();
