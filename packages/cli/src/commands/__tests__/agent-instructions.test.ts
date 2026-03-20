import {
  buildAgentInstructions,
  createAgentInstructionsCommand,
  AGENT_HINT,
} from '../agent-instructions.js';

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

    it('explains how to derive the longid from --json .id', () => {
      const data = buildAgentInstructions();
      expect(data.linkSyntax.derivingLongId).toBeTruthy();
      expect(data.linkSyntax.derivingLongId.length).toBeGreaterThan(20);
    });

    it('includes link examples', () => {
      const data = buildAgentInstructions();
      expect(data.linkSyntax.examples.length).toBeGreaterThan(0);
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

    it('--json outputs valid JSON with linkSyntax, jsonDiscovery, mcpSetup', async () => {
      const cmd = createAgentInstructionsCommand();
      await cmd.parseAsync(['--json'], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      const parsed = JSON.parse(output);
      expect(parsed).toHaveProperty('linkSyntax');
      expect(parsed).toHaveProperty('jsonDiscovery');
      expect(parsed).toHaveProperty('mcpSetup');
    });

    it('--json-format outputs schema description mentioning linkSyntax', async () => {
      const cmd = createAgentInstructionsCommand();
      await cmd.parseAsync(['--json-format'], { from: 'user' });
      const output = (consoleLogSpy.mock.calls as string[][])
        .map((args) => args.join(' '))
        .join('\n');
      expect(output).toContain('linkSyntax');
    });
  });

  describe('AGENT_HINT', () => {
    it('contains "agent-instructions" so it can be found in --help output', () => {
      expect(AGENT_HINT).toContain('agent-instructions');
    });
  });
});
