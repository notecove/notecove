/**
 * Tests for `notecove debug` command's scope summary.
 *
 * Covers:
 * - Events access is shown when the config scope grants events:subscribe
 * - A hint to run `notecove init --events` is shown when it doesn't
 */
jest.mock('../../config/notecove-file', () => ({
  findNotecoveConfig: jest.fn(),
}));

jest.mock('@notecove/shared/constants/instance-registry', () => ({
  listInstances: jest.fn().mockResolvedValue([]),
  isInstanceAlive: jest.fn(),
}));

import * as notecoveFile from '../../config/notecove-file';
import { debugCommand } from '../debug';

function makeConfigResult(events?: { subscribe: boolean }) {
  return {
    path: '/fake/.notecove',
    config: {
      version: 2 as const,
      profileId: 'test-profile',
      scope: {
        projects: { mode: 'all' as const, allowedSlugs: [] },
        storage: { mode: 'none' as const },
        events,
      },
      sharedSecret: 'secret',
    },
  };
}

describe('notecove debug command', () => {
  let consoleLogSpy: jest.SpyInstance;

  beforeEach(() => {
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleLogSpy.mockRestore();
  });

  async function runDebug(): Promise<void> {
    await debugCommand.parseAsync(['node', 'notecove']);
  }

  function loggedLines(): string[] {
    return consoleLogSpy.mock.calls.map((args) => String(args[0]));
  }

  it('shows events access when the config scope grants events:subscribe', async () => {
    (notecoveFile.findNotecoveConfig as jest.Mock).mockReturnValue(
      makeConfigResult({ subscribe: true })
    );

    await runDebug();

    expect(loggedLines().some((line) => /Events access: subscribe/.test(line))).toBe(true);
  });

  it('hints at notecove init --events when the config scope lacks events:subscribe', async () => {
    (notecoveFile.findNotecoveConfig as jest.Mock).mockReturnValue(makeConfigResult(undefined));

    await runDebug();

    expect(
      loggedLines().some((line) => /Events access: none.*notecove init --events/.test(line))
    ).toBe(true);
  });
});
