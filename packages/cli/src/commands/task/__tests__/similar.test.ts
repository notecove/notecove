/**
 * Tests for `notecove task similar <task-slug>` command.
 *
 * Slug resolution (slug → noteId) happens via resolveSlugOrExit(),
 * then findSimilarTasks(taskId) is called with the resolved noteId.
 */
import { createTaskSimilarCommand } from '../similar.js';
import * as utils from '../../../utils/index.js';
import { createMockAPIClient } from '../../../__tests__/test-utils.js';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
  getProjectSlug: jest.fn().mockReturnValue('TEST'),
  resolveSlugOrExit: jest.fn(),
}));

const MOCK_CONFIG = {
  version: 2,
  profileId: 'test',
  scope: {
    projects: { mode: 'all', allowedSlugs: [] },
    storage: { mode: 'all' },
  },
  sharedSecret: 'secret',
  projectSlugPrefix: 'TEST',
};

function makeSimilarResult(
  noteId: string,
  title: string,
  score: number,
  extra: Record<string, unknown> = {}
) {
  return {
    noteId,
    title,
    sdId: 'sd-1',
    folderId: null,
    created: 1700000000000,
    modified: 1700000100000,
    heading: null,
    distance: 1 - score,
    inboundLinkCount: 0,
    score,
    ...extra,
  };
}

describe('task similar command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let cmd: Command;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    cmd = createTaskSimilarCommand();

    mockClient = createMockAPIClient({
      findSimilarTasks: jest.fn().mockResolvedValue({ results: [] }),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: MOCK_CONFIG,
      path: '/path/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);
    (utils.resolveSlugOrExit as jest.Mock).mockResolvedValue('note-id-from-slug');

    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    processExitSpy.mockRestore();
  });

  it('resolves slug and calls findSimilarTasks with the noteId', async () => {
    (utils.resolveSlugOrExit as jest.Mock).mockResolvedValue('resolved-note-id');

    await cmd.parseAsync(['node', 'test', 'TEST-abc']);

    expect(utils.resolveSlugOrExit).toHaveBeenCalledWith(mockClient, 'TEST-abc', 'TEST');
    expect(mockClient.findSimilarTasks).toHaveBeenCalledWith('resolved-note-id', undefined);
  });

  it('passes --limit to findSimilarTasks', async () => {
    (utils.resolveSlugOrExit as jest.Mock).mockResolvedValue('task-note-id');

    await cmd.parseAsync(['node', 'test', 'TEST-xyz', '--limit', '3']);

    expect(mockClient.findSimilarTasks).toHaveBeenCalledWith('task-note-id', 3);
  });

  it('displays ranked results in human-readable format', async () => {
    mockClient.findSimilarTasks.mockResolvedValue({
      results: [
        makeSimilarResult('note-1', 'Related Item One', 0.9),
        makeSimilarResult('note-2', 'Related Item Two', 0.8),
      ],
    });

    await cmd.parseAsync(['node', 'test', 'TEST-abc']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toMatch(/Related Item One/);
    expect(output).toMatch(/Related Item Two/);
    expect(output).toMatch(/0\.[89][0-9]*/); // score shown
  });

  it('shows task badge for task results', async () => {
    mockClient.findSimilarTasks.mockResolvedValue({
      results: [
        makeSimilarResult('task-2', 'Another Task', 0.85, {
          task: { slug: 'TEST-def', stateColor: '#abc' },
        }),
      ],
    });

    await cmd.parseAsync(['node', 'test', 'TEST-abc']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toMatch(/Another Task/);
    expect(output).toMatch(/TEST-def|Task/);
  });

  it('outputs JSON when --json is used', async () => {
    mockClient.findSimilarTasks.mockResolvedValue({
      results: [makeSimilarResult('note-1', 'Test Item', 0.88)],
    });

    await cmd.parseAsync(['node', 'test', 'TEST-abc', '--json']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    const parsed = JSON.parse(output) as unknown[];
    expect(Array.isArray(parsed)).toBe(true);
    expect((parsed[0] as Record<string, unknown>).noteId).toBe('note-1');
  });

  it('shows "No similar results" when empty', async () => {
    await cmd.parseAsync(['node', 'test', 'TEST-abc']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toMatch(/no similar/i);
  });

  it('handles semantic_search_disabled error gracefully', async () => {
    mockClient.findSimilarTasks.mockRejectedValue(new Error('semantic_search_disabled'));

    await expect(cmd.parseAsync(['node', 'test', 'TEST-abc'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalled();
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('exits with error when slug argument is missing', async () => {
    await expect(cmd.parseAsync(['node', 'test'])).rejects.toThrow('process.exit called');

    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  // ─── Full ID display ───────────────────────────────────────────────────────

  it('shows full note ID in result (not truncated to 8 chars)', async () => {
    const fullNoteId = 'abcdef0123456789abcdef01';
    mockClient.findSimilarTasks.mockResolvedValue({
      results: [makeSimilarResult(fullNoteId, 'Related Note', 0.9)],
    });

    await cmd.parseAsync(['node', 'test', 'TEST-abc']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toContain(fullNoteId);
  });

  describe('--json-schema output', () => {
    it('emits a valid JSON Schema for the array of similar results', async () => {
      await cmd.parseAsync(['node', 'test', 'TEST-abc', '--json-schema']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const printed = JSON.parse(output);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      const itemSchema = printed.items;
      expect(itemSchema.additionalProperties).toBe(false);
      expect(itemSchema.properties).toHaveProperty('inboundLinkCount');
      expect(itemSchema.properties).toHaveProperty('task');
      expect(mockClient.findSimilarTasks).not.toHaveBeenCalled();
    });
  });
});
