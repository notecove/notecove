import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../utils/index.js';
import { jsonSchemaOption } from '../utils/json-schema-option.js';
import { printJsonLine, printJsonSchema } from '../utils/json-schema-runtime.js';
import { EventSchema, EventWithSnapshotSchema } from '@notecove/shared/schemas';

function formatEvent(parsed: Record<string, unknown>, seqOverride?: string): void {
  const rawSeq = parsed['seq'];
  const seq =
    seqOverride ??
    (typeof rawSeq === 'number' || typeof rawSeq === 'string' ? String(rawSeq) : undefined);
  const type = typeof parsed['type'] === 'string' ? parsed['type'] : '(unknown)';
  const source = typeof parsed['source'] === 'string' ? parsed['source'] : '';
  const item = parsed['item'] as { type?: string; id?: string } | undefined;
  const ts = typeof parsed['timestamp'] === 'string' ? parsed['timestamp'] : '';

  const seqLabel = seq !== undefined ? chalk.dim(`[${seq}]`) : '';
  const typeLabel = chalk.bold(type);
  const sourceLabel = source === 'sync' ? chalk.yellow('sync') : chalk.green('local');
  const itemLabel = item?.id ? chalk.dim(`${item.type}/${item.id}`) : '';

  console.log(`${seqLabel} ${typeLabel} ${sourceLabel} ${itemLabel} ${chalk.dim(ts)}`);

  const payload = parsed['payload'];
  if (payload && typeof payload === 'object' && Object.keys(payload).length > 0) {
    console.log(chalk.dim('  ' + JSON.stringify(payload)));
  }
}

export function createEventsRecentCommand(): Command {
  const cmd = new Command('recent')
    .description(
      'Show recent buffered events (non-streaming). Useful for polling and MCP tool use.'
    )
    .option('--since <seq>', 'Only show events after this sequence number (default: all buffered)')
    .option('--limit <n>', 'Maximum number of events to return (default: 100)', parseInt)
    .option('--types <patterns>', 'Comma-separated event type patterns to filter (e.g. "task.*")')
    .option('--json', 'Output raw JSON per line (default: pretty-print)');
  jsonSchemaOption(cmd);
  cmd.action(
    async (options: {
      since?: string;
      limit?: number;
      types?: string;
      json?: boolean;
      jsonSchema?: boolean;
    }) => {
      if (options.jsonSchema) {
        printJsonSchema(EventSchema);
        return;
      }

      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const result = await client.getRecentEvents({
          since: options.since !== undefined ? parseInt(options.since, 10) : undefined,
          limit: options.limit,
          types: options.types,
        });

        for (const event of result.events) {
          if (options.json) {
            printJsonLine(EventSchema, event);
          } else {
            formatEvent(event);
          }
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(chalk.red(`Error: ${msg}`));
        process.exit(1);
      }
    }
  );
  return cmd;
}

export function createEventsCommand(): Command {
  const cmd = new Command('events')
    .description(
      'Subscribe to the Notecove event stream (SSE). Prints events as they arrive. Press Ctrl+C to stop.\n\n' +
        'Use "notecove events recent" for non-streaming (polling) access to recent events.'
    )
    .option(
      '--types <patterns>',
      'Comma-separated event type patterns to filter (e.g. "task.*,note.created")'
    )
    .option(
      '--detail <level>',
      'Event detail level: "minimal" (default) or "full" (includes current DB state)',
      'minimal'
    )
    .option(
      '--last-event-id <seq>',
      'Replay events since this sequence number (SSE Last-Event-ID cursor)'
    )
    .option('--json', 'Output raw JSON per line (default: pretty-print)');
  jsonSchemaOption(cmd);
  cmd.action(
    async (options: {
      types?: string;
      detail?: string;
      lastEventId?: string;
      json?: boolean;
      jsonSchema?: boolean;
    }) => {
      if (options.jsonSchema) {
        printJsonSchema(options.detail === 'full' ? EventWithSnapshotSchema : EventSchema);
        return;
      }

      const { config } = getConfigOrFail();
      const client = await getClient(config);

      const controller = new AbortController();

      // Clean shutdown on Ctrl+C
      process.once('SIGINT', () => {
        controller.abort();
      });

      const eventSchema = options.detail === 'full' ? EventWithSnapshotSchema : EventSchema;

      try {
        await client.streamEvents(
          {
            types: options.types,
            detail: options.detail,
            lastEventId: options.lastEventId,
          },
          (frame) => {
            let parsed: Record<string, unknown>;
            try {
              parsed = JSON.parse(frame.data) as Record<string, unknown>;
            } catch {
              // Non-JSON frame — print as-is
              console.log(frame.data);
              return;
            }

            if (options.json) {
              printJsonLine(eventSchema, parsed);
            } else {
              formatEvent(parsed, frame.id);
            }
          },
          controller.signal
        );
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(chalk.red(`Error: ${msg}`));
        process.exit(1);
      }
    }
  );

  cmd.addCommand(createEventsRecentCommand());
  return cmd;
}

export const eventsCommand = createEventsCommand();
