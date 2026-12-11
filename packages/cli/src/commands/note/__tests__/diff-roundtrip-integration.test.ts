/**
 * CLI-level integration test for gh#119: the documented create -> show --raw
 * -> diff -> edit --diff-file workflow must apply cleanly against the exact
 * bug repro content, and must not corrupt the code span. Also guards against
 * the specific bug-2 regression: diffing against plain `--format markdown`
 * output (which includes a metadata header) must fail to apply, which is
 * exactly why the CLI help text (fixed in Step 4) tells agents to use --raw.
 */
import { createCreateCommand } from '../create';
import { showCommand } from '../show';
import { createEditCommand } from '../edit';
import * as utils from '../../../utils/index';
import { ApiError } from '../../../client/api-client';
import { createTwoFilesPatch, applyPatch } from 'diff';
import type { Command } from 'commander';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { createMockAPIClient } from '../../../__tests__/test-utils';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

// The exact gh#119 repro: bold text immediately adjacent to an inline code span.
const REPRO_CONTENT = 'Heads up team.\n\n**Do NOT set **`FOO_BAR`**.**\n\nThanks!';

describe('gh#119 full repro: create -> show --raw -> diff -> edit --diff-file', () => {
  let createCommand: Command;
  let editCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;
  let tempDir: string;
  let noteStore: { content: string };

  beforeEach(() => {
    createCommand = createCreateCommand();
    editCommand = createEditCommand();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc119-diff-test-'));
    noteStore = { content: REPRO_CONTENT };

    mockClient = createMockAPIClient({
      createNote: jest.fn().mockImplementation(() => ({
        id: 'note-119',
        title: 'Heads up team.',
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        pinned: false,
        content: noteStore.content,
      })),
      getNote: jest.fn().mockImplementation(() => ({
        id: 'note-119',
        title: 'Heads up team.',
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        pinned: false,
        content: noteStore.content,
      })),
      // Simulates the real server: apply the unified diff to the actual
      // stored (raw) content, throwing like production does on conflict.
      updateNote: jest.fn().mockImplementation((id: string, options: { diffContent?: string }) => {
        if (options.diffContent) {
          const result = applyPatch(noteStore.content, options.diffContent);
          if (result === false) {
            throw new ApiError('Failed to apply diff: Context mismatch');
          }
          noteStore.content = result;
        }
        return {
          id,
          title: 'Heads up team.',
          folderId: null,
          created: Date.now(),
          modified: Date.now(),
          pinned: false,
          content: noteStore.content,
        };
      }),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: {
        version: 2,
        profileId: 'test',
        scope: {
          projects: { mode: 'allowlist', allowedSlugs: ['TEST'] },
          storage: { mode: 'none' },
        },
        sharedSecret: 'secret',
        projectSlugPrefix: 'TEST',
      },
      path: '/path/to/.notecove',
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
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('applies a diff generated against --raw output cleanly, leaving the code span untouched', async () => {
    await createCommand.parseAsync([
      'node',
      'test',
      '--content',
      REPRO_CONTENT,
      '--format',
      'markdown',
    ]);
    expect(mockClient.createNote).toHaveBeenCalled();
    consoleLogSpy.mockClear();

    // `notecove note show <id> --format markdown --raw`
    await showCommand.parseAsync(['node', 'test', 'note-119', '--format', 'markdown', '--raw']);
    const rawOutput = consoleLogSpy.mock.calls.map((c) => String(c[0])).join('\n');
    expect(rawOutput).toBe(REPRO_CONTENT);
    expect(rawOutput).not.toContain('Content:');
    expect(rawOutput).not.toContain('ID: note-119');

    // One unrelated one-word change, generated against the clean --raw output.
    const modifiedContent = rawOutput.replace('Heads up team.', 'Heads up everyone.');
    const diff = createTwoFilesPatch('a/note', 'b/note', rawOutput, modifiedContent, '', '', {
      context: 3,
    });
    const diffFile = path.join(tempDir, 'patch.diff');
    fs.writeFileSync(diffFile, diff, 'utf-8');

    await editCommand.parseAsync(['node', 'test', 'note-119', '--diff-file', diffFile]);

    // No context-mismatch error, no process.exit(1).
    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(processExitSpy).not.toHaveBeenCalled();

    // The one-word change applied, and the code span is untouched - no stray
    // asterisks leaked in (the original gh#119 corruption).
    expect(noteStore.content).toContain('Heads up everyone.');
    expect(noteStore.content).toContain('`FOO_BAR`');
    expect(noteStore.content).not.toContain('*FOO_BAR');
    expect(noteStore.content).not.toContain('FOO_BAR*');
  });

  it('regression guard: a diff generated against plain --format markdown (no --raw) fails to apply', async () => {
    await createCommand.parseAsync([
      'node',
      'test',
      '--content',
      REPRO_CONTENT,
      '--format',
      'markdown',
    ]);
    consoleLogSpy.mockClear();

    // `notecove note show <id> --format markdown` (bug 2's old, wrong instruction - no --raw)
    await showCommand.parseAsync(['node', 'test', 'note-119', '--format', 'markdown']);
    const headerOutput = consoleLogSpy.mock.calls.map((c) => String(c[0])).join('\n');
    // Confirms the metadata header is actually present in this output, which
    // is exactly what breaks diff context when --raw is omitted.
    expect(headerOutput).toContain('Content:');
    expect(headerOutput).toContain('ID: note-119');

    const modifiedHeaderOutput = headerOutput.replace('Heads up team.', 'Heads up everyone.');
    const badDiff = createTwoFilesPatch(
      'a/note',
      'b/note',
      headerOutput,
      modifiedHeaderOutput,
      '',
      '',
      { context: 3 }
    );
    const diffFile = path.join(tempDir, 'bad-patch.diff');
    fs.writeFileSync(diffFile, badDiff, 'utf-8');

    await expect(
      editCommand.parseAsync(['node', 'test', 'note-119', '--diff-file', diffFile])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('Failed to apply diff')
    );
    // The hint hint now correctly points agents at --raw.
    const allCalls = consoleErrorSpy.mock.calls.flat().join(' ');
    expect(allCalls).toContain('--raw');
    // Store is untouched - the bad diff never applied.
    expect(noteStore.content).toBe(REPRO_CONTENT);
  });
});
