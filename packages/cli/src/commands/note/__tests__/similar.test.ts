/**
 * Tests for `notecove note similar <note-id>` command.
 */
import { createNoteSimilarCommand } from '../similar.js';
import * as utils from '../../../utils/index.js';
import { createMockAPIClient } from '../../../__tests__/test-utils.js';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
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

describe('note similar command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let cmd: Command;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    cmd = createNoteSimilarCommand();

    mockClient = createMockAPIClient({
      findSimilarNotes: jest.fn().mockResolvedValue({ results: [] }),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: MOCK_CONFIG,
      path: '/path/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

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

  it('calls findSimilarNotes with the given note ID', async () => {
    await cmd.parseAsync(['node', 'test', 'note-abc123']);

    expect(mockClient.findSimilarNotes).toHaveBeenCalledWith('note-abc123', undefined);
  });

  it('passes --limit to findSimilarNotes', async () => {
    await cmd.parseAsync(['node', 'test', 'note-abc', '--limit', '5']);

    expect(mockClient.findSimilarNotes).toHaveBeenCalledWith('note-abc', 5);
  });

  it('displays ranked results in human-readable format', async () => {
    mockClient.findSimilarNotes.mockResolvedValue({
      results: [
        makeSimilarResult('note-1', 'Similar Note One', 0.92),
        makeSimilarResult('note-2', 'Similar Note Two', 0.85),
      ],
    });

    await cmd.parseAsync(['node', 'test', 'note-src']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toMatch(/Similar Note One/);
    expect(output).toMatch(/Similar Note Two/);
    expect(output).toMatch(/0\.9[0-9]/); // score shown
  });

  it('shows heading when present', async () => {
    mockClient.findSimilarNotes.mockResolvedValue({
      results: [makeSimilarResult('note-1', 'Note Title', 0.8, { heading: 'Introduction' })],
    });

    await cmd.parseAsync(['node', 'test', 'note-src']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toMatch(/Introduction/);
  });

  it('shows task badge for task results', async () => {
    mockClient.findSimilarNotes.mockResolvedValue({
      results: [
        makeSimilarResult('task-1', 'A Task', 0.88, {
          task: { slug: 'TEST-abc', stateColor: '#00c' },
        }),
      ],
    });

    await cmd.parseAsync(['node', 'test', 'note-src']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toMatch(/A Task/);
    expect(output).toMatch(/TEST-abc|Task/);
  });

  it('outputs JSON when --json is used', async () => {
    mockClient.findSimilarNotes.mockResolvedValue({
      results: [makeSimilarResult('note-1', 'Test Note', 0.9)],
    });

    await cmd.parseAsync(['node', 'test', 'note-src', '--json']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    const parsed = JSON.parse(output) as unknown[];
    expect(Array.isArray(parsed)).toBe(true);
    expect((parsed[0] as Record<string, unknown>).noteId).toBe('note-1');
  });

  it('shows "No similar results" when empty', async () => {
    await cmd.parseAsync(['node', 'test', 'note-src']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toMatch(/no similar/i);
  });

  it('handles semantic_search_disabled error gracefully', async () => {
    const err = new Error('semantic_search_disabled');
    mockClient.findSimilarNotes.mockRejectedValue(err);

    await expect(cmd.parseAsync(['node', 'test', 'note-src'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalled();
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('exits with error when note ID argument is missing', async () => {
    await expect(cmd.parseAsync(['node', 'test'])).rejects.toThrow('process.exit called');

    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  // ─── Full ID display ───────────────────────────────────────────────────────

  it('shows full note ID in result (not truncated to 8 chars)', async () => {
    const fullNoteId = 'abcdef0123456789abcdef01';
    mockClient.findSimilarNotes.mockResolvedValue({
      results: [makeSimilarResult(fullNoteId, 'Some Note', 0.9)],
    });

    await cmd.parseAsync(['node', 'test', 'src-note-id']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toContain(fullNoteId);
  });

  it('shows full source note ID in header (not truncated to 8 chars)', async () => {
    const fullNoteId = 'abcdef0123456789abcdef01';
    mockClient.findSimilarNotes.mockResolvedValue({
      results: [makeSimilarResult('result-note-1', 'Result', 0.9)],
    });

    await cmd.parseAsync(['node', 'test', fullNoteId]);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toContain(fullNoteId);
  });

  describe('--json-schema output', () => {
    it('emits a valid JSON Schema for the array of similar results', async () => {
      await cmd.parseAsync(['node', 'test', 'note-src', '--json-schema']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const printed = JSON.parse(output);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      const itemSchema = printed.items;
      expect(itemSchema.additionalProperties).toBe(false);
      expect(itemSchema.properties).toHaveProperty('inboundLinkCount');
      expect(itemSchema.properties).toHaveProperty('task');
      expect(mockClient.findSimilarNotes).not.toHaveBeenCalled();
    });
  });
});
