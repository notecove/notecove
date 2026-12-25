import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { spawnSync } from 'child_process';
import { z } from 'zod';
import { findNotecoveInvocation } from '../../utils/find-notecove-bin.js';
import { CLI_VERSION } from '../../version.js';

const TOOL_DESCRIPTION = `Run any notecove CLI command by passing its arguments as an array.

Available top-level commands:
  note     - list, show, create, edit, delete, pin, open, comments
  task     - list, show, create, change, delete, tree, open, comments, ready
  folder   - list, create, rename, delete
  project  - list, show, create, change, archive, restore, board (list, show, create, change, delete)
  sd       - list, create, rename, delete
  search   - full-text search across notes and tasks
  open     - open a note or task in the desktop app
  events   - subscribe to the event stream or poll recent events
  channel  - list, create, show, post, messages, reply, react, edit-message, delete-message,
             delete, restore, purge, export, history (list, diff, tag)
  profiles - list available profiles

## Event stream

The "events" command provides access to the Notecove event bus:

  ["events", "recent", "--json"]
    Returns recent buffered events as JSON (non-streaming, suitable for polling).
    Each line is one JSON event with fields: id, seq, type, timestamp, source, item, payload.

  ["events", "recent", "--since", "<seq>", "--json"]
    Returns only events after the given sequence number (Last-Event-ID cursor).
    Use the seq field from a previous response as the cursor.

  ["events", "recent", "--types", "task.*", "--json"]
    Filter by event type patterns (comma-separated).

  ["events", "recent", "--limit", "20", "--json"]
    Limit number of returned events.

Typical polling pattern:
  1. Call ["events", "recent", "--json"] to get current state
  2. Record the highest seq value seen
  3. Call ["events", "recent", "--since", "<last-seq>", "--json"] to get new events

Event types include: task.created, task.modified, task.deleted, note.created, note.modified,
note.deleted, folder.updated, project.created, project.modified, project.deleted,
smart_folder.item_matched, smart_folder.item_unmatched, sync.completed

## Channel messages

MCP tools can't hold a long-lived connection, so new chat messages are polled with a
durable, opaque cursor — the same spirit as "events recent --since" above, but this is
a separate, per-channel cursor (the nextCursor field), not the event bus's seq number.

  ["channel", "messages", "<channel-id>", "--json"]
    Returns current messages as JSON, including a nextCursor field.

  ["channel", "messages", "<channel-id>", "--since", "<cursor>", "--json"]
    Returns only messages posted after the given cursor. The cursor is opaque:
    pass back exactly what a previous response's nextCursor field returned.

Typical polling pattern:
  1. Call ["channel", "messages", "<channel-id>", "--json"] to get current state
  2. Record the nextCursor value from the response
  3. Call ["channel", "messages", "<channel-id>", "--since", "<cursor>", "--json"] for new messages

Other channel commands:
  ["channel", "create", "<name>", "--sd", "<ref>"]
  ["channel", "post", "<channel-id>", "<content>"]
  ["channel", "reply", "<channel-id>", "<message-id>", "<content>"]
  ["channel", "react", "<channel-id>", "<message-id>", "<emoji>"]
  ["channel", "history", "list", "<channel-id>"]   (edit history: list/diff/tag only — no restore/duplicate)

## Discovering output schemas

Before processing --json output from any command, call the same command with
--json-format to get the exact field names and types. This costs one extra call
but saves fumbling through unknown structure.

  ["task", "list", "--json-format"]
  ["task", "show", "--json-format"]
  ["note", "list", "--json-format"]
  ["note", "show", "--json-format"]
  ["folder", "list", "--json-format"]
  ["search", "--json-format"]
  ["project", "list", "--json-format"]
  ["project", "show", "--json-format"]
  ["project", "change", "--json-format"]
  ["project", "board", "list", "--json-format"]
  ["project", "board", "show", "--json-format"]
  ["project", "board", "create", "--json-format"]   (documents the --columns-file input)
  ["project", "board", "change", "--json-format"]
  ["sd", "list", "--json-format"]

Use --json on most commands to get structured JSON output.
Use --help on any command or subcommand for full usage.

## Link syntax

Notes and tasks support wiki-style links in their content. Use these when
creating notes or tasks that reference other notes or tasks.

  Task link:  [[T:longid|display text]]
  Note link:  [[longid|display text]]         (bare ID, no prefix)
  Heading:    [[longid#heading-id|display text]]

The longid is derived from the id field returned by --json: strip the project
prefix and colon from the id field.

  id field:  "NOTE-k7r:gk0z65pfqd32qgwzkdw1d29"
  longid:    "k7rgk0z65pfqd32qgwzkdw1d29"   (drop "NOTE-" and ":")

Example note content using links:
  "See [[T:k7rgk0z65pfqd32qgwzkdw1d29|Fix login bug]] for context."
  "Related note: [[abc123def456gh789ijk012lmno|Architecture overview]]"

Run ["agent-instructions", "--json"] for the full link format reference.

## Examples

  ["task", "list", "--project", "NOTE", "--state", "Doing", "--json"]
  ["task", "show", "NOTE-abc", "--project", "NOTE", "--json"]
  ["task", "create", "My new task", "--project", "NOTE", "--type", "cli"]
  ["task", "change", "NOTE-abc", "--state", "Done", "--project", "NOTE"]
  ["note", "list", "--folder", "<folder-id>", "--json"]
  ["note", "show", "<note-id>", "--format", "markdown"]
  ["note", "create", "--folder", "<folder-id>", "--content-file", "/path/to/file.md", "--format", "markdown", "--json"]
  ["folder", "list", "--json"]
  ["search", "my query", "--json"]
  ["task", "comments", "list", "NOTE-abc", "--project", "NOTE"]
  ["note", "comments", "reply", "<note-id>", "<thread-id>", "My reply"]

## Exporting notes

  ["note", "export", "--format", "docx", "<note-id>", "--output", "/path/to/out.docx"]
    Exports a single note to DOCX and writes it to a file. Prints {"saved": "/absolute/path"} on success.

  ["note", "export", "--format", "docx", "--folder", "<folder-id>", "--output-dir", "/path/to/dir"]
    Batch-exports all notes in a folder to DOCX files. Prints {"exported": N, "errors": [...]} on completion.

IMPORTANT: Without --output, bytes are streamed to stdout — not useful via MCP. Always pass --output
(single note) or --output-dir (batch) so output is written to a file you can reference afterward.`;

/**
 * Creates and configures the MCP server with the notecove passthrough tool.
 * Returns the server ready to be connected to a transport.
 */
export function createMcpServer(): McpServer {
  const server = new McpServer(
    { name: 'notecove', version: CLI_VERSION },
    { instructions: TOOL_DESCRIPTION }
  );

  server.registerTool(
    'notecove',
    {
      description: TOOL_DESCRIPTION,
      inputSchema: {
        args: z
          .array(z.string())
          .describe(
            'Arguments to pass to the notecove CLI, e.g. ["task", "list", "--project", "NOTE", "--json"]'
          ),
      },
    },
    ({ args }) => {
      const { command, prependArgs } = findNotecoveInvocation();

      const result = spawnSync(command, [...prependArgs, ...args], {
        encoding: 'utf-8',
        env: { ...process.env },
        // Don't shell-expand — spawn takes array args directly
      });

      // On success return stdout only — stderr is diagnostics and would corrupt JSON output.
      // On failure include both so errors are always visible to Claude.
      const isError = result.status !== 0;
      const parts = isError
        ? [result.stdout, result.stderr].filter((s) => typeof s === 'string' && s.trim().length > 0)
        : [result.stdout].filter((s) => typeof s === 'string' && s.trim().length > 0);
      const output = parts.join('\n') || '(no output)';

      // spawnError means we couldn't even start the process
      if (result.error) {
        return {
          content: [
            { type: 'text' as const, text: `Failed to run notecove: ${result.error.message}` },
          ],
          isError: true,
        };
      }

      return {
        content: [{ type: 'text' as const, text: output }],
        isError,
      };
    }
  );

  return server;
}
