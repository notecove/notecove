/**
 * Tests for `notecove debug resolve-slug` (gh#130 ticket autolink debug tool).
 *
 * This command is a thin print harness over already-tested shared logic
 * (parseTaskSlug + createSlugMatcher, the same pair resolveSlugOrExit uses) -
 * these tests only check that it wires the pieces together and reports each
 * resolution outcome (exact/ambiguous/not_found/not-slug-shaped) correctly.
 */
const passthrough = (s: string): string => s;
const chainable: Record<string, unknown> = {};
for (const key of ['red', 'yellow', 'cyan', 'bold', 'underline', 'green', 'dim']) {
  chainable[key] = Object.assign(passthrough, chainable);
}
jest.mock('chalk', () => ({ __esModule: true, default: chainable, ...chainable }));

jest.mock('../../utils/index.js', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

import { debugResolveSlugCommand } from '../debug-resolve-slug';
import * as utils from '../../utils/index.js';

// Crockford Base32 ids (26 chars); TASK_1/TASK_2 share the 'abc' prefix.
const TASK_1_ID = 'abcd0000000000000000000000';
const TASK_2_ID = 'abce0000000000000000000000';

function makeTask(id: string, title: string) {
  return { id, title };
}

describe('notecove debug resolve-slug', () => {
  let mockClient: { listTasks: jest.Mock };
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    mockClient = { listTasks: jest.fn().mockResolvedValue([]) };

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: { profileId: 'test', scope: {}, sharedSecret: 'secret' },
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
  });

  it('reports exact for a prefix matching exactly one task', async () => {
    mockClient.listTasks.mockResolvedValue([makeTask(TASK_1_ID, 'Fix the thing')]);

    await debugResolveSlugCommand.parseAsync(['node', 'test', 'FOO-abcd']);

    expect(mockClient.listTasks).toHaveBeenCalledWith(
      expect.objectContaining({ projectSlugPrefix: 'foo' })
    );
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('exact'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Fix the thing'));
  });

  it('reports ambiguous and lists every match when a prefix fits multiple tasks', async () => {
    mockClient.listTasks.mockResolvedValue([
      makeTask(TASK_1_ID, 'First match'),
      makeTask(TASK_2_ID, 'Second match'),
    ]);

    await debugResolveSlugCommand.parseAsync(['node', 'test', 'FOO-abc']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('ambiguous'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('First match'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Second match'));
  });

  it('reports not_found when nothing matches', async () => {
    mockClient.listTasks.mockResolvedValue([makeTask(TASK_1_ID, 'Fix the thing')]);

    await debugResolveSlugCommand.parseAsync(['node', 'test', 'FOO-zzz']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('not_found'));
  });

  it('exits with an error for a non-slug-shaped argument', async () => {
    await expect(
      debugResolveSlugCommand.parseAsync(['node', 'test', 'not a slug'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('Not a slug-shaped'));
  });
});
