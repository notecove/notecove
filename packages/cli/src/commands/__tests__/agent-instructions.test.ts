import {
  buildAgentInstructions,
  createAgentInstructionsCommand,
  AGENT_HINT,
} from '../agent-instructions.js';
import { AgentInstructionsDataSchema } from '@notecove/shared/schemas';

describe('agent-instructions', () => {
  describe('buildAgentInstructions()', () => {
    it('returns task link syntax using [[T:longid|text]] format', () => {
      const data = buildAgentInstructions();
      expect(data.linkSyntax.taskLink).toMatch(/\[\[T:/);
      expect(data.linkSyntax.taskLink).toContain('|');
    });

    it('returns note link syntax using bare ID (no N: prefix)', () => {
      const data = buildAgentInstructions();
      expect(data.linkSyntax.noteLink).not.toMatch(/\[\[N:/);
      expect(data.linkSyntax.noteLink).toMatch(/\[\[/);
    });

    it('returns heading link syntax with # fragment', () => {
      const data = buildAgentInstructions();
      expect(data.linkSyntax.headingLink).toContain('#');
    });

    it('returns folder link syntax using [[F:longid|path]] format', () => {
      const data = buildAgentInstructions();
      expect(data.linkSyntax.folderLink).toMatch(/\[\[F:/);
      expect(data.linkSyntax.folderLink).toContain('|');
    });

    it('explains how to derive the longid from --json .id', () => {
      const data = buildAgentInstructions();
      expect(data.linkSyntax.derivingLongId).toBeTruthy();
      expect(data.linkSyntax.derivingLongId.length).toBeGreaterThan(20);
    });

    it('includes link examples', () => {
      const data = buildAgentInstructions();
      expect(data.linkSyntax.examples.length).toBeGreaterThan(0);
    });

    it('lists the board commands (with input schemas) in JSON discovery', () => {
      const data = buildAgentInstructions();
      expect(data.jsonDiscovery.examples).toEqual(
        expect.arrayContaining([
          'notecove project show --json-format',
          'notecove project board create --json-format',
          'notecove project board change --json-format',
        ])
      );
    });

    it('returns JSON discovery info with --json-format examples', () => {
      const data = buildAgentInstructions();
      expect(data.jsonDiscovery.description).toBeTruthy();
      expect(data.jsonDiscovery.examples.length).toBeGreaterThan(0);
      expect(data.jsonDiscovery.examples.every((e) => e.includes('--json-format'))).toBe(true);
    });

    it('returns MCP setup info referencing --print-config', () => {
      const data = buildAgentInstructions();
      expect(data.mcpSetup.description).toBeTruthy();
      expect(data.mcpSetup.command).toContain('mcp');
      expect(data.mcpSetup.command).toContain('--print-config');
    });

    it('returns pagination info with default limits for note list, task list, and search', () => {
      const data = buildAgentInstructions();
      expect(data.pagination).toBeDefined();
      expect(data.pagination.commandsWithLimits).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ command: 'note list', defaultLimit: 50 }),
          expect.objectContaining({ command: 'task list', defaultLimit: 50 }),
          expect.objectContaining({ command: 'search', defaultLimit: 50 }),
        ])
      );
    });

    it('returns pagination info mentioning commands with no limit', () => {
      const data = buildAgentInstructions();
      expect(data.pagination.noLimitCommands).toEqual(
        expect.arrayContaining(['folder list', 'project list', 'sd list'])
      );
    });

    it('returns pagination callout text advising agents to check result count', () => {
      const data = buildAgentInstructions();
      expect(data.pagination.callout).toBeTruthy();
      expect(data.pagination.callout).toContain('limit');
    });

    it('pagination callout warns explicitly about silent truncation', () => {
      const data = buildAgentInstructions();
      // Must warn that agents will silently miss results past the limit
      expect(data.pagination.callout).toMatch(/silently|miss|partial/i);
    });

    it('pagination callout describes the pagination pattern', () => {
      const data = buildAgentInstructions();
      // Should describe how to paginate (--offset pattern)
      expect(data.pagination.callout).toMatch(/--offset|pattern|paginate/i);
    });
  });

  describe('command invocation', () => {
    let consoleLogSpy: jest.SpyInstance;
    let processExitSpy: jest.SpyInstance;

    beforeEach(() => {
      consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {
        throw new Error('process.exit called');
      });
    });

    afterEach(() => {
      jest.clearAllMocks();
      consoleLogSpy.mockRestore();
      processExitSpy.mockRestore();
    });

    it('default output contains task link syntax', async () => {
      const cmd = createAgentInstructionsCommand();
      await cmd.parseAsync([], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      expect(output).toContain('[[T:');
    });

    it('default output contains --json-format reference', async () => {
      const cmd = createAgentInstructionsCommand();
      await cmd.parseAsync([], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      expect(output).toContain('--json-format');
    });

    it('default output contains MCP setup reference', async () => {
      const cmd = createAgentInstructionsCommand();
      await cmd.parseAsync([], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      expect(output).toContain('mcp');
    });

    it('--json outputs valid JSON with linkSyntax, jsonDiscovery, mcpSetup, pagination', async () => {
      const cmd = createAgentInstructionsCommand();
      await cmd.parseAsync(['--json'], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      const parsed = JSON.parse(output);
      expect(parsed).toHaveProperty('linkSyntax');
      expect(parsed).toHaveProperty('jsonDiscovery');
      expect(parsed).toHaveProperty('mcpSetup');
      expect(parsed).toHaveProperty('pagination');
    });

    it('default output contains pagination section', async () => {
      const cmd = createAgentInstructionsCommand();
      await cmd.parseAsync([], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      expect(output).toContain('Pagination');
      expect(output).toContain('note list');
      expect(output).toContain('task list');
    });

    it('--json-format outputs schema description mentioning linkSyntax', async () => {
      const cmd = createAgentInstructionsCommand();
      await cmd.parseAsync(['--json-format'], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      expect(output).toContain('linkSyntax');
    });

    it('--json-schema prints the AgentInstructionsDataSchema (gh#123)', async () => {
      const cmd = createAgentInstructionsCommand();
      await cmd.parseAsync(['--json-schema'], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      const printed = JSON.parse(output) as {
        $schema: string;
        properties: Record<string, unknown>;
      };
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.properties.linkSyntax).toBeDefined();
      expect(printed.properties.attachmentInsertion).toBeDefined();
    });

    it('--json output actually validates against AgentInstructionsDataSchema (gh#123)', async () => {
      const cmd = createAgentInstructionsCommand();
      await cmd.parseAsync(['--json'], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      const parsed: unknown = JSON.parse(output);
      expect(() => AgentInstructionsDataSchema.parse(parsed)).not.toThrow();
    });
  });

  describe('--json-format schema doc', () => {
    it('documents the diffEditing, headingLinkWorkflow, and attachmentInsertion sections', async () => {
      const cmd = createAgentInstructionsCommand();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      await cmd.parseAsync(['--json-format'], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      consoleLogSpy.mockRestore();
      expect(output).toContain('diffEditing');
      expect(output).toContain('headingLinkWorkflow');
      expect(output).toContain('attachmentInsertion');
    });
  });

  describe('AGENT_HINT', () => {
    it('contains "agent-instructions" so it can be found in --help output', () => {
      expect(AGENT_HINT).toContain('agent-instructions');
    });
  });

  describe('stdinInput heredocHint', () => {
    it('stdinInput.heredocHint is defined and truthy', () => {
      const data = buildAgentInstructions();
      expect(data.stdinInput.heredocHint).toBeTruthy();
    });

    it('heredocHint contains the word "heredoc"', () => {
      const data = buildAgentInstructions();
      expect(data.stdinInput.heredocHint).toMatch(/heredoc/i);
    });

    it("heredocHint contains << 'EOF' syntax", () => {
      const data = buildAgentInstructions();
      expect(data.stdinInput.heredocHint).toContain("<< 'EOF'");
    });

    it('default human-readable output includes heredoc hint', async () => {
      const cmd = createAgentInstructionsCommand();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      await cmd.parseAsync([], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      consoleLogSpy.mockRestore();
      expect(output).toMatch(/heredoc/i);
    });

    it('--json output includes stdinInput.heredocHint', async () => {
      const cmd = createAgentInstructionsCommand();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      await cmd.parseAsync(['--json'], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      consoleLogSpy.mockRestore();
      const parsed = JSON.parse(output) as { stdinInput?: { heredocHint?: string } };
      expect(parsed.stdinInput?.heredocHint).toBeTruthy();
    });
  });

  describe('inlineComments', () => {
    it('buildAgentInstructions includes inlineComments section', () => {
      const data = buildAgentInstructions();
      expect(data.inlineComments).toBeDefined();
    });

    it('inlineComments documents --mark-line flag', () => {
      const data = buildAgentInstructions();
      const text = JSON.stringify(data.inlineComments);
      expect(text).toContain('--mark-line');
    });

    it('inlineComments documents --mark-col-start and --mark-col-end flags', () => {
      const data = buildAgentInstructions();
      const text = JSON.stringify(data.inlineComments);
      expect(text).toContain('--mark-col-start');
      expect(text).toContain('--mark-col-end');
    });

    it('inlineComments notes that --mark-col-end is exclusive', () => {
      const data = buildAgentInstructions();
      const text = JSON.stringify(data.inlineComments);
      expect(text).toMatch(/exclusive/i);
    });

    it('inlineComments documents --mark-text flag', () => {
      const data = buildAgentInstructions();
      const text = JSON.stringify(data.inlineComments);
      expect(text).toContain('--mark-text');
    });

    it('inlineComments explains --format text line-counting workflow', () => {
      const data = buildAgentInstructions();
      const text = JSON.stringify(data.inlineComments);
      expect(text).toContain('--format text');
    });

    it('inlineComments explains lines are 1-indexed from content start', () => {
      const data = buildAgentInstructions();
      const text = JSON.stringify(data.inlineComments);
      expect(text).toMatch(/1-indexed|one.indexed/i);
    });

    it('default human-readable output includes Inline comments section', async () => {
      const cmd = createAgentInstructionsCommand();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      await cmd.parseAsync([], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      consoleLogSpy.mockRestore();
      expect(output).toMatch(/inline comments/i);
    });

    it('default human-readable output includes --mark-line in inline comments section', async () => {
      const cmd = createAgentInstructionsCommand();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      await cmd.parseAsync([], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      consoleLogSpy.mockRestore();
      expect(output).toContain('--mark-line');
    });

    it('--json output includes inlineComments field', async () => {
      const cmd = createAgentInstructionsCommand();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      await cmd.parseAsync(['--json'], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      consoleLogSpy.mockRestore();
      const parsed = JSON.parse(output) as { inlineComments?: unknown };
      expect(parsed).toHaveProperty('inlineComments');
    });
  });

  describe('diffEditing', () => {
    it('buildAgentInstructions includes diffEditing section', () => {
      const data = buildAgentInstructions();
      expect(data.diffEditing).toBeDefined();
    });

    it('diffEditing documents --diff as MCP-safe flag', () => {
      const data = buildAgentInstructions();
      expect(data.diffEditing.mcpFlag).toContain('--diff');
      expect(data.diffEditing.mcpFlag).toMatch(/mcp/i);
    });

    it('diffEditing warns that --diff-file - does not work via MCP', () => {
      const data = buildAgentInstructions();
      expect(data.diffEditing.shellFlag).toContain('--diff-file');
      const text = data.diffEditing.shellFlag.toLowerCase();
      expect(text).toMatch(/not work|does not|doesn't/i);
      expect(text).toContain('mcp');
    });

    it('diffEditing includes MCP tool call example with --diff', () => {
      const data = buildAgentInstructions();
      expect(data.diffEditing.mcpExample).toContain('--diff');
      expect(data.diffEditing.mcpExample).toContain('note');
      expect(data.diffEditing.mcpExample).toContain('edit');
    });

    it('diffEditing error hint mentions re-fetching with --format markdown --raw', () => {
      const data = buildAgentInstructions();
      expect(data.diffEditing.errorHint).toContain('--format markdown');
      // gh#119: plain --format markdown output includes a metadata header
      // that breaks diff application; the hint must say --raw too.
      expect(data.diffEditing.errorHint).toContain('--raw');
    });

    it('diffEditing description tells agents to fetch with --raw before diffing (gh#119)', () => {
      const data = buildAgentInstructions();
      expect(data.diffEditing.description).toContain('--raw');
    });

    it('default human-readable output includes diff editing section', async () => {
      const cmd = createAgentInstructionsCommand();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      await cmd.parseAsync([], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      consoleLogSpy.mockRestore();
      expect(output).toMatch(/diff editing/i);
      expect(output).toContain('--diff');
    });

    it('--json output includes diffEditing field', async () => {
      const cmd = createAgentInstructionsCommand();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      await cmd.parseAsync(['--json'], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      consoleLogSpy.mockRestore();
      const parsed = JSON.parse(output) as { diffEditing?: unknown };
      expect(parsed).toHaveProperty('diffEditing');
    });
  });

  describe('headingLinkWorkflow', () => {
    it('buildAgentInstructions includes headingLinkWorkflow section', () => {
      const data = buildAgentInstructions();
      expect(data.headingLinkWorkflow).toBeDefined();
    });

    it('headingLinkWorkflow describes using note headings command', () => {
      const data = buildAgentInstructions();
      const text = JSON.stringify(data.headingLinkWorkflow);
      expect(text).toMatch(/note headings/i);
    });

    it('headingLinkWorkflow mentions notecove open to populate heading IDs', () => {
      const data = buildAgentInstructions();
      const text = JSON.stringify(data.headingLinkWorkflow);
      expect(text).toMatch(/notecove open|open.*note|note.*open/i);
    });

    it('headingLinkWorkflow explains the h_XXXXXXXX heading ID format', () => {
      const data = buildAgentInstructions();
      const text = JSON.stringify(data.headingLinkWorkflow);
      expect(text).toMatch(/h_/);
    });

    it('headingLinkWorkflow explains [[#headingId|text]] link syntax', () => {
      const data = buildAgentInstructions();
      const text = JSON.stringify(data.headingLinkWorkflow);
      expect(text).toContain('[[#');
    });

    it('default human-readable output includes heading link workflow section', async () => {
      const cmd = createAgentInstructionsCommand();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      await cmd.parseAsync([], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      consoleLogSpy.mockRestore();
      expect(output).toMatch(/heading link|note headings/i);
    });

    it('--json output includes headingLinkWorkflow field', async () => {
      const cmd = createAgentInstructionsCommand();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      await cmd.parseAsync(['--json'], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      consoleLogSpy.mockRestore();
      const parsed = JSON.parse(output) as { headingLinkWorkflow?: unknown };
      expect(parsed).toHaveProperty('headingLinkWorkflow');
    });
  });

  describe('attachmentInsertion', () => {
    it('buildAgentInstructions includes attachmentInsertion section', () => {
      const data = buildAgentInstructions();
      expect(data.attachmentInsertion).toBeDefined();
    });

    it('overview describes the 3-step workflow', () => {
      const data = buildAgentInstructions();
      expect(data.attachmentInsertion.overview).toBeTruthy();
      expect(data.attachmentInsertion.overview).toMatch(/3 steps|three steps/i);
    });

    it('markdownInsertion references markdownRef from upload response', () => {
      const data = buildAgentInstructions();
      const text = JSON.stringify(data.attachmentInsertion.markdownInsertion);
      expect(text).toContain('markdownRef');
    });

    it('nodeInsertion documents notecovePdf node type', () => {
      const data = buildAgentInstructions();
      const text = JSON.stringify(data.attachmentInsertion.nodeInsertion);
      expect(text).toContain('notecovePdf');
    });

    it('nodeInsertion documents notecoveFile and notecoveVideo node types', () => {
      const data = buildAgentInstructions();
      const text = JSON.stringify(data.attachmentInsertion.nodeInsertion);
      expect(text).toContain('notecoveFile');
      expect(text).toContain('notecoveVideo');
    });

    it('nodeInsertion notecoveImage schema uses type "notecoveImage" (not a parenthetical)', () => {
      const data = buildAgentInstructions();
      const imageSchema = data.attachmentInsertion.nodeInsertion.nodeSchemas.find(
        (s) => s.type === 'notecoveImage'
      );
      expect(imageSchema).toBeDefined();
      expect(imageSchema!.type).toBe('notecoveImage');
    });

    it('imageIdFormat explains the notes_/tasks_ imageId format for notecoveImage', () => {
      const data = buildAgentInstructions();
      const text = data.attachmentInsertion.nodeInsertion.imageIdFormat;
      expect(text).toMatch(/notes_.*noteId.*attachmentId|tasks_.*taskId.*attachmentId/);
    });

    it('taskEquivalent explains tasks use the same workflow', () => {
      const data = buildAgentInstructions();
      expect(data.attachmentInsertion.taskEquivalent).toBeTruthy();
      expect(data.attachmentInsertion.taskEquivalent).toMatch(/task/i);
    });

    it('default human-readable output includes embedding attachments section', async () => {
      const cmd = createAgentInstructionsCommand();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      await cmd.parseAsync([], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      consoleLogSpy.mockRestore();
      expect(output).toMatch(/embedding attachments/i);
      expect(output).toContain('notecovePdf');
    });

    it('--json output includes attachmentInsertion field', async () => {
      const cmd = createAgentInstructionsCommand();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      await cmd.parseAsync(['--json'], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      consoleLogSpy.mockRestore();
      const parsed = JSON.parse(output) as { attachmentInsertion?: unknown };
      expect(parsed).toHaveProperty('attachmentInsertion');
    });
  });

  describe('channelMessaging', () => {
    it('buildAgentInstructions includes channelMessaging section', () => {
      const data = buildAgentInstructions();
      expect(data.channelMessaging).toBeDefined();
    });

    it('channelMessaging lists the channel subcommands', () => {
      const data = buildAgentInstructions();
      const text = JSON.stringify(data.channelMessaging);
      expect(text).toMatch(/channel create/);
      expect(text).toMatch(/channel list/);
      expect(text).toMatch(/channel post/);
      expect(text).toMatch(/channel messages/);
      expect(text).toMatch(/channel reply/);
      expect(text).toMatch(/channel react/);
      expect(text).toMatch(/channel history/);
    });

    it('channelMessaging documents the --since <cursor> polling idiom', () => {
      const data = buildAgentInstructions();
      expect(data.channelMessaging.pollingPattern).toContain('--since');
      expect(data.channelMessaging.pollingPattern).toMatch(/cursor/i);
    });

    it('channelMessaging explains the durable cursor is not the in-memory event bus', () => {
      const data = buildAgentInstructions();
      expect(data.channelMessaging.description).toMatch(/durable/i);
      expect(data.channelMessaging.description).toMatch(/long-lived connection|event bus/i);
    });

    it('channelMessaging includes an example tool call using --since', () => {
      const data = buildAgentInstructions();
      expect(data.channelMessaging.example).toContain('channel');
      expect(data.channelMessaging.example).toContain('--since');
    });

    it('default human-readable output includes Channels section', async () => {
      const cmd = createAgentInstructionsCommand();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      await cmd.parseAsync([], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      consoleLogSpy.mockRestore();
      expect(output).toMatch(/channel/i);
      expect(output).toContain('--since');
    });

    it('--json output includes channelMessaging field', async () => {
      const cmd = createAgentInstructionsCommand();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      await cmd.parseAsync(['--json'], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      consoleLogSpy.mockRestore();
      const parsed = JSON.parse(output) as { channelMessaging?: unknown };
      expect(parsed).toHaveProperty('channelMessaging');
    });

    it('--json output validates against AgentInstructionsDataSchema with channelMessaging present', async () => {
      const cmd = createAgentInstructionsCommand();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      await cmd.parseAsync(['--json'], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      consoleLogSpy.mockRestore();
      const parsed: unknown = JSON.parse(output);
      expect(() => AgentInstructionsDataSchema.parse(parsed)).not.toThrow();
    });
  });

  describe('noteFormats', () => {
    it('buildAgentInstructions includes noteFormats section', () => {
      const data = buildAgentInstructions();
      expect(data.noteFormats).toBeDefined();
    });

    it('noteFormats documents markdown-with-comments as recommended format for content+reviews', () => {
      const data = buildAgentInstructions();
      expect(data.noteFormats.markdownWithComments).toBeTruthy();
      expect(data.noteFormats.markdownWithComments).toContain('markdown-with-comments');
    });

    it('noteFormats explains it replaces the two-call pattern', () => {
      const data = buildAgentInstructions();
      expect(data.noteFormats.markdownWithComments).toMatch(
        /one call|single call|replaces|two.call/i
      );
    });

    it('default human-readable output includes markdown-with-comments format reference', async () => {
      const cmd = createAgentInstructionsCommand();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      await cmd.parseAsync([], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      consoleLogSpy.mockRestore();
      expect(output).toContain('markdown-with-comments');
    });

    it('--json output includes noteFormats field', async () => {
      const cmd = createAgentInstructionsCommand();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      await cmd.parseAsync(['--json'], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      consoleLogSpy.mockRestore();
      const parsed = JSON.parse(output) as { noteFormats?: unknown };
      expect(parsed).toHaveProperty('noteFormats');
    });
  });
});
