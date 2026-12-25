import { Command } from 'commander';
import { AGENT_INSTRUCTIONS_FORMAT } from '../utils/json-format.js';
import { diffSourceCommand, diffSourceRequirement } from '@notecove/shared';
import { jsonSchemaOption } from '../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../utils/json-schema-runtime.js';
import { AgentInstructionsDataSchema } from '@notecove/shared/schemas';

/**
 * Structured data returned by buildAgentInstructions().
 * Also the shape of the --json output.
 */
interface AgentInstructionsData {
  linkSyntax: {
    taskLink: string;
    noteLink: string;
    headingLink: string;
    folderLink: string;
    derivingLongId: string;
    examples: string[];
  };
  jsonDiscovery: {
    description: string;
    examples: string[];
  };
  mcpSetup: {
    description: string;
    command: string;
  };
  stdinInput: {
    description: string;
    supportedCommands: string[];
    examples: string[];
    heredocHint: string;
  };
  pagination: {
    callout: string;
    commandsWithLimits: Array<{ command: string; defaultLimit: number }>;
    noLimitCommands: string[];
  };
  noteFormats: {
    markdownWithComments: string;
  };
  channelMessaging: {
    description: string;
    commands: Array<{ command: string; description: string }>;
    pollingPattern: string;
    example: string;
  };
  inlineComments: {
    lineCountingWorkflow: string;
    flags: Array<{ flag: string; description: string }>;
    markTextTip: string;
  };
  diffEditing: {
    description: string;
    mcpFlag: string;
    shellFlag: string;
    mcpExample: string;
    shellExample: string;
    errorHint: string;
  };
  headingLinkWorkflow: {
    description: string;
    steps: string[];
    example: string;
    caveat: string;
  };
  attachmentInsertion: {
    overview: string;
    markdownInsertion: {
      description: string;
      steps: string[];
      example: string;
    };
    nodeInsertion: {
      description: string;
      steps: string[];
      nodeSchemas: Array<{ type: string; attrs: string; note?: string }>;
      imageIdFormat: string;
      example: string;
    };
    taskEquivalent: string;
  };
}

/**
 * Pure function — builds the agent instructions data.
 * Extracted so tests can verify content without Commander.
 */
export function buildAgentInstructions(): AgentInstructionsData {
  return {
    linkSyntax: {
      taskLink: '[[T:longid|display text]]',
      noteLink: '[[longid|display text]]',
      headingLink: '[[longid#heading-id|display text]]',
      folderLink: '[[F:longid|folder path]]',
      derivingLongId:
        'From --json output: strip the project prefix and colon from the id field. ' +
        'e.g. "NOTE-k7r:gk0z65pfqd32qgwzkdw1d29" → "k7rgk0z65pfqd32qgwzkdw1d29"',
      examples: [
        '[[T:k7rgk0z65pfqd32qgwzkdw1d29|Fix login bug]]',
        '[[abc123def456gh789ijk012lmno|Architecture overview]]',
        '[[abc123def456gh789ijk012lmno#h_aBcDeFgH|Architecture overview § Intro]]',
        '[[F:p3qr7st8uvwx9yz0ab1cd2ef3g|Work / Projects]]',
      ],
    },
    jsonDiscovery: {
      description:
        'Before processing --json output from any command, call the same command with ' +
        '--json-format to get exact field names and types.',
      examples: [
        'notecove task list --json-format',
        'notecove task show --json-format',
        'notecove note list --json-format',
        'notecove note show --json-format',
        'notecove folder list --json-format',
        'notecove search --json-format',
        'notecove project list --json-format',
        'notecove project show --json-format',
        'notecove project change --json-format',
        'notecove project board list --json-format',
        'notecove project board show --json-format',
        'notecove project board create --json-format',
        'notecove project board change --json-format',
        'notecove sd list --json-format',
      ],
    },
    mcpSetup: {
      description:
        'To configure Claude Desktop to use NoteCove via the MCP protocol, ' +
        'run the following command and paste its output into your Claude Desktop config:',
      command: 'notecove mcp --print-config',
    },
    stdinInput: {
      description:
        'Pass --content-file - to read content from stdin (standard Unix convention). ' +
        'Interactive confirmation prompts are automatically suppressed when stdin is not a TTY ' +
        '(e.g. when piping or scripting), so --force is not required in pipelines.',
      supportedCommands: [
        'notecove note create --content-file -',
        'notecove note edit --content-file -',
        'notecove note edit --append-file -',
        'notecove note edit --diff-file -',
        'notecove task create --content-file -',
        'notecove task change --content-file -',
      ],
      examples: [
        'echo "# My Note" | notecove note create --title "My Note" --content-file -',
        'cat report.md | notecove note create --title "Report" --content-file -',
        'echo "new content" | notecove note edit <id> --content-file -',
        'git diff HEAD | notecove note edit <id> --diff-file -',
        '# Delete without prompt when piped (isTTY is false automatically):',
        'echo | notecove note delete <id>',
      ],
      heredocHint:
        'Prefer heredoc syntax when content is self-contained — it avoids the mktemp → write → rm ' +
        'cycle (typically 2–3 extra tool calls):\n' +
        "  notecove note create --folder <id> --content-file - --format markdown --json << 'EOF'\n" +
        '  # My Note\n' +
        '  Content here.\n' +
        '  EOF',
    },
    pagination: {
      callout:
        'IMPORTANT: These commands default to 50 results and silently truncate — if result count ' +
        'equals the limit, you are seeing a partial view. An agent that stops at 50 will miss ' +
        'everything beyond. Always paginate with --offset when exhaustively processing ' +
        '(bulk-delete, audit, scan). Pattern: --offset 0 --limit 50, then --offset 50 --limit 50, ' +
        'until result count < limit.',
      commandsWithLimits: [
        { command: 'note list', defaultLimit: 50 },
        { command: 'task list', defaultLimit: 50 },
        { command: 'search', defaultLimit: 50 },
      ],
      noLimitCommands: ['folder list', 'project list', 'sd list'],
    },
    noteFormats: {
      markdownWithComments:
        'Use --format markdown-with-comments to get note content AND comment threads ' +
        'in a single call. This replaces the two-call pattern of fetching markdown then ' +
        'JSON separately. The response content field contains the note markdown followed ' +
        'by a "## Comments" section with each thread: author, text, line number, and replies.',
    },
    channelMessaging: {
      description:
        'Chat channels are SD-scoped message streams. New messages are polled with a ' +
        'durable, opaque cursor (the nextCursor field from a previous response) — not the ' +
        'in-memory event bus, which is not durable across restarts and cannot support a ' +
        "long-lived connection anyway, since MCP tools can't hold one.",
      commands: [
        { command: 'channel create <name> --sd <ref>', description: 'Create a channel' },
        { command: 'channel list --sd <ref>', description: 'List channels in a storage dir' },
        { command: 'channel show <channel-id>', description: 'Show channel details' },
        { command: 'channel post <channel-id> <content>', description: 'Post a message' },
        {
          command: 'channel messages <channel-id> --since <cursor>',
          description: 'List messages after the given cursor (polling idiom, see below)',
        },
        {
          command: 'channel reply <channel-id> <message-id> <content>',
          description: 'Reply to a message',
        },
        {
          command: 'channel react <channel-id> <message-id> <emoji>',
          description: 'Add an emoji reaction to a message',
        },
        {
          command: 'channel edit-message <channel-id> <message-id> <content>',
          description: 'Edit a message (marks it "(edited)")',
        },
        {
          command: 'channel delete-message <channel-id> <message-id>',
          description: 'Soft-delete a message',
        },
        { command: 'channel delete <channel-id>', description: 'Soft-delete a channel' },
        { command: 'channel restore <channel-id>', description: 'Restore a soft-deleted channel' },
        { command: 'channel purge <channel-id>', description: 'Permanently delete a channel' },
        {
          command: 'channel export <channel-id> --format markdown|json',
          description: 'Export a channel transcript to a file',
        },
        {
          command: 'channel history list|diff|tag <channel-id>',
          description:
            'View channel edit history (list sessions, diff between two points, manage tags). ' +
            'No restore/duplicate for channels (dropped — too disruptive for a live multi-party transcript).',
        },
      ],
      pollingPattern:
        'Same spirit as the "events recent --since" idiom above: ' +
        '1. Call channel messages <id> --json to get current state. ' +
        '2. Record the nextCursor value from the response. ' +
        '3. Call channel messages <id> --since <cursor> --json to get only new messages. ' +
        'The cursor is opaque — do not parse or construct it, only pass back what the server returned.',
      example: '["channel", "messages", "<channel-id>", "--since", "<cursor>", "--json"]',
    },
    inlineComments: {
      lineCountingWorkflow:
        'To anchor a comment to a text range, first run `note show --format text` to get ' +
        'correct line numbers. Lines are 1-indexed from the first line of content ' +
        '(the metadata header shown in CLI output does not count).',
      flags: [
        {
          flag: '--mark-line <n>',
          description: 'Line number (1-indexed, from content start)',
        },
        {
          flag: '--mark-col-start <n>',
          description: 'Start column (1-indexed)',
        },
        {
          flag: '--mark-col-end <n>',
          description: 'End column (1-indexed, exclusive)',
        },
        {
          flag: '--mark-text <text>',
          description:
            'Expected text at the selection — validated against the document. ' +
            'Use this to catch off-by-one errors.',
        },
      ],
      markTextTip:
        'Always pass --mark-text with the exact string you expect at the selection. ' +
        'The server validates it against the document and rejects the request if it ' +
        "doesn't match, catching line/column miscalculations before the comment is stored.",
    },
    headingLinkWorkflow: {
      description:
        'Heading IDs (h_XXXXXXXX format) are assigned by the desktop editor when a note is first ' +
        'opened. To write heading links in a note, use this 4-step workflow:',
      steps: [
        '1. Create the note without any heading links (use placeholder text if needed)',
        '2. Run `notecove open <noteId>` to open the note in the desktop editor — this triggers ' +
          'heading ID assignment and saves IDs to the database',
        '3. Run `notecove note headings <noteId> --json` to retrieve the heading IDs',
        '4. Edit the note to replace placeholders with correct [[#h_XXXXXXXX|display text]] links',
      ],
      example:
        '# After step 3, headings --json returns:\n' +
        '# { "headings": [{ "id": "h_aBcDeFgH", "text": "Introduction", "level": 1 }] }\n' +
        '# Use in note content as: [[#h_aBcDeFgH|Introduction]]',
      caveat:
        'If notecove note headings returns an empty array, the note has not been opened in the ' +
        'desktop editor yet. You must run `notecove open <noteId>` and wait for the editor to ' +
        'load before heading IDs are populated.',
    },
    diffEditing: {
      description:
        'Use `note edit --diff` to apply a unified diff patch to a note. ' +
        `The ${diffSourceRequirement()}.`,
      mcpFlag:
        '--diff <content>  (MCP-safe: pass diff inline as a string argument — ' +
        'use this when invoking via MCP tool calls)',
      shellFlag:
        '--diff-file <path>  (shell/piping: read diff from a file or stdin via -; ' +
        'NOTE: --diff-file - does NOT work via MCP because stdin is occupied by the MCP protocol)',
      mcpExample:
        '["note", "edit", "<id>", "--diff", "--- a/note\\n+++ b/note\\n@@ -1 +1 @@\\n-old\\n+new\\n"]',
      shellExample: 'git diff HEAD | notecove note edit <id> --diff-file -',
      errorHint:
        'If the diff fails to apply (context mismatch), re-fetch the current note content ' +
        `with \`${diffSourceCommand('<id>')}\` and regenerate the diff.`,
    },
    attachmentInsertion: {
      overview:
        'Agents can embed attachments as inline blocks in notes and tasks (images, PDFs, videos, ' +
        'generic files). The workflow is 3 steps: (1) create the note/task to get its ID, ' +
        '(2) upload the file with `note attachment add <noteId> <file> --json` to get ' +
        'attachmentId, sdId, and markdownRef, (3) edit the note content to embed the attachment. ' +
        'For images use the markdown path (simpler). For PDFs, videos, and files use the JSON path.',
      markdownInsertion: {
        description:
          'Images can be embedded using markdown format. The `markdownRef` field returned by ' +
          '`note attachment add --json` is exactly the markdown syntax needed — ' +
          'e.g. `![photo.png](attachmentId)`. Append it to note content with `note edit --append`.',
        steps: [
          '1. noteId = notecove note create ... --json  (get the note ID)',
          '2. upload = notecove note attachment add <noteId> <image-file> --json  (get attachmentId, markdownRef)',
          '3. notecove note edit <noteId> --append <upload.markdownRef> --format markdown',
        ],
        example:
          '# Step 2 returns:\n' +
          '# { "attachmentId": "abc123...", "sdId": "sd-abc", "markdownRef": "![chart.png](abc123...)" }\n' +
          '# Step 3: append that markdownRef to embed the image as an inline block\n' +
          'notecove note edit <noteId> --append "![chart.png](abc123...)" --format markdown',
      },
      nodeInsertion: {
        description:
          'PDFs, videos, and generic files must be embedded using JSON format (ProseMirror). ' +
          'Fetch the current note content as JSON with `note show --format json`, add the ' +
          'attachment node to the content array, then write back with `note edit --format json`.',
        steps: [
          '1. noteId = notecove note create ... --json',
          '2. upload = notecove note attachment add <noteId> <file> --json  (get attachmentId, sdId, filename, mimeType, size)',
          '3. doc = notecove note show <noteId> --format json  (get current ProseMirror doc)',
          '4. Append an attachment node to doc.content[], then:',
          '5. notecove note edit <noteId> --content <json-string> --format json',
        ],
        nodeSchemas: [
          {
            type: 'notecovePdf',
            attrs:
              '{ "attachmentId": "<attachmentId>", "sdId": "<sdId>", "filename": "<filename>", "pageCount": null }',
          },
          {
            type: 'notecoveVideo',
            attrs:
              '{ "attachmentId": "<attachmentId>", "sdId": "<sdId>", "filename": "<filename>", "width": null, "height": null, "duration": null }',
          },
          {
            type: 'notecoveFile',
            attrs:
              '{ "attachmentId": "<attachmentId>", "sdId": "<sdId>", "filename": "<filename>", "mimeType": "<mimeType>", "size": <size> }',
          },
          {
            type: 'notecoveImage',
            attrs:
              '{ "imageId": "notes_<noteId>_<attachmentId>", "sdId": "<sdId>", "alt": "", "caption": "" }',
            note: 'JSON path only — see imageIdFormat below. Use markdownInsertion for images when possible.',
          },
        ],
        imageIdFormat:
          'For notecoveImage via JSON: imageId must be "notes_<noteId>_<attachmentId>" for notes ' +
          'or "tasks_<taskId>_<attachmentId>" for tasks. Use the markdown path instead when possible.',
        example:
          '# Append a PDF node to an existing doc:\n' +
          'doc = JSON.parse(notecove note show <noteId> --format json)\n' +
          'doc.content.push({ type: "notecovePdf", attrs: { attachmentId: "abc123", sdId: "sd-x", filename: "report.pdf", pageCount: null } })\n' +
          "notecove note edit <noteId> --content '<json>' --format json",
      },
      taskEquivalent:
        'All of the above works identically for tasks: replace `note` with `task` in all commands ' +
        '(e.g. `notecove task attachment add <taskId> <file> --json`). ' +
        'For notecoveImage via JSON, use "tasks_<taskId>_<attachmentId>" as the imageId.',
    },
  };
}

/**
 * Hint text appended to the root --help output so agents discover this command.
 */
export const AGENT_HINT =
  '\nIf you are an AI agent: run `notecove agent-instructions` for link syntax, ' +
  'JSON output patterns, and MCP setup reference.\n';

function renderHumanReadable(data: AgentInstructionsData): string {
  const lines: string[] = [];

  lines.push('## Link syntax');
  lines.push('');
  lines.push(`  Task link:    ${data.linkSyntax.taskLink}`);
  lines.push(`  Note link:    ${data.linkSyntax.noteLink}`);
  lines.push(`  Heading link: ${data.linkSyntax.headingLink}`);
  lines.push(`  Folder link:  ${data.linkSyntax.folderLink}`);
  lines.push('');
  lines.push(`  Deriving the longid: ${data.linkSyntax.derivingLongId}`);
  lines.push('');
  lines.push('  Examples:');
  for (const ex of data.linkSyntax.examples) {
    lines.push(`    ${ex}`);
  }

  lines.push('');
  lines.push('## JSON output discovery');
  lines.push('');
  lines.push(`  ${data.jsonDiscovery.description}`);
  lines.push('');
  for (const ex of data.jsonDiscovery.examples) {
    lines.push(`    ${ex}`);
  }

  lines.push('');
  lines.push('## MCP setup');
  lines.push('');
  lines.push(`  ${data.mcpSetup.description}`);
  lines.push('');
  lines.push(`    ${data.mcpSetup.command}`);

  lines.push('');
  lines.push('## Stdin input (--content-file -)');
  lines.push('');
  lines.push(`  ${data.stdinInput.description}`);
  lines.push('');
  lines.push('  Supported commands:');
  for (const cmd of data.stdinInput.supportedCommands) {
    lines.push(`    ${cmd}`);
  }
  lines.push('');
  lines.push('  Examples:');
  for (const ex of data.stdinInput.examples) {
    lines.push(`    ${ex}`);
  }
  lines.push('');
  lines.push(`  Tip: ${data.stdinInput.heredocHint}`);

  lines.push('');
  lines.push('## Pagination');
  lines.push('');
  lines.push('  Commands with default limits (50 results):');
  for (const { command } of data.pagination.commandsWithLimits) {
    lines.push(`    ${command}`);
  }
  lines.push('');
  lines.push(`  Commands with no limit: ${data.pagination.noLimitCommands.join(', ')}`);
  lines.push('');
  lines.push(`  ${data.pagination.callout}`);

  lines.push('');
  lines.push('## Note formats');
  lines.push('');
  lines.push(`  ${data.noteFormats.markdownWithComments}`);

  lines.push('');
  lines.push('## Channels');
  lines.push('');
  lines.push(`  ${data.channelMessaging.description}`);
  lines.push('');
  lines.push('  Commands:');
  for (const { command, description } of data.channelMessaging.commands) {
    lines.push(`    ${command}  — ${description}`);
  }
  lines.push('');
  lines.push(`  Polling pattern: ${data.channelMessaging.pollingPattern}`);
  lines.push('');
  lines.push(`  Example: ${data.channelMessaging.example}`);

  lines.push('');
  lines.push('## Inline comments');
  lines.push('');
  lines.push(`  ${data.inlineComments.lineCountingWorkflow}`);
  lines.push('');
  lines.push('  Flags:');
  for (const { flag, description } of data.inlineComments.flags) {
    lines.push(`    ${flag}  — ${description}`);
  }
  lines.push('');
  lines.push(`  Tip: ${data.inlineComments.markTextTip}`);

  lines.push('');
  lines.push('## Heading link workflow (note headings)');
  lines.push('');
  lines.push(`  ${data.headingLinkWorkflow.description}`);
  lines.push('');
  for (const step of data.headingLinkWorkflow.steps) {
    lines.push(`    ${step}`);
  }
  lines.push('');
  lines.push('  Example:');
  for (const line of data.headingLinkWorkflow.example.split('\n')) {
    lines.push(`    ${line}`);
  }
  lines.push('');
  lines.push(`  Note: ${data.headingLinkWorkflow.caveat}`);

  lines.push('');
  lines.push('## Diff editing (note edit --diff / --diff-file)');
  lines.push('');
  lines.push(`  ${data.diffEditing.description}`);
  lines.push('');
  lines.push(`  ${data.diffEditing.mcpFlag}`);
  lines.push(`  ${data.diffEditing.shellFlag}`);
  lines.push('');
  lines.push('  MCP example:');
  lines.push(`    ${data.diffEditing.mcpExample}`);
  lines.push('');
  lines.push('  Shell example:');
  lines.push(`    ${data.diffEditing.shellExample}`);
  lines.push('');
  lines.push(`  ${data.diffEditing.errorHint}`);

  lines.push('');
  lines.push('## Embedding attachments in notes/tasks');
  lines.push('');
  lines.push(`  ${data.attachmentInsertion.overview}`);
  lines.push('');
  lines.push('  --- Image insertion (markdown path, simpler) ---');
  lines.push('');
  lines.push(`  ${data.attachmentInsertion.markdownInsertion.description}`);
  lines.push('');
  lines.push('  Steps:');
  for (const step of data.attachmentInsertion.markdownInsertion.steps) {
    lines.push(`    ${step}`);
  }
  lines.push('');
  lines.push('  Example:');
  for (const line of data.attachmentInsertion.markdownInsertion.example.split('\n')) {
    lines.push(`    ${line}`);
  }
  lines.push('');
  lines.push('  --- PDF / video / file insertion (JSON path) ---');
  lines.push('');
  lines.push(`  ${data.attachmentInsertion.nodeInsertion.description}`);
  lines.push('');
  lines.push('  Steps:');
  for (const step of data.attachmentInsertion.nodeInsertion.steps) {
    lines.push(`    ${step}`);
  }
  lines.push('');
  lines.push('  Node schemas (add to doc.content[]):');
  for (const { type, attrs, note } of data.attachmentInsertion.nodeInsertion.nodeSchemas) {
    lines.push(`    { type: "${type}", attrs: ${attrs} }${note ? `  // ${note}` : ''}`);
  }
  lines.push('');
  lines.push(`  Note: ${data.attachmentInsertion.nodeInsertion.imageIdFormat}`);
  lines.push('');
  lines.push('  Example:');
  for (const line of data.attachmentInsertion.nodeInsertion.example.split('\n')) {
    lines.push(`    ${line}`);
  }
  lines.push('');
  lines.push(`  Tasks: ${data.attachmentInsertion.taskEquivalent}`);

  return lines.join('\n');
}

export function createAgentInstructionsCommand(): Command {
  return jsonSchemaOption(
    new Command('agent-instructions')
      .description('Print usage patterns and link syntax reference for AI agents')
      .option('--json', 'Output as JSON')
      .option('--json-format', 'Describe the --json output schema and exit')
  ).action((options: { json?: boolean; jsonFormat?: boolean; jsonSchema?: boolean }) => {
    if (options.jsonFormat) {
      console.log(AGENT_INSTRUCTIONS_FORMAT);
      return;
    }

    if (options.jsonSchema) {
      printJsonSchema(AgentInstructionsDataSchema);
      return;
    }

    const data = buildAgentInstructions();

    if (options.json) {
      printJson(AgentInstructionsDataSchema, data);
      return;
    }

    console.log(renderHumanReadable(data));
  });
}

export const agentInstructionsCommand = createAgentInstructionsCommand();
