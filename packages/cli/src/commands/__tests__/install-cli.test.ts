/**
 * Tests for the `notecove install-cli` command: flag wiring, plus an end-to-end
 * `parseAsync` exercise of the action handler with the shared provisioning module
 * mocked (its own behavior is covered by `remote-cli-provision.test.ts`).
 */
jest.mock('../../lib/remote-cli-provision.js', () => ({
  installCliOnRemote: jest.fn(),
}));
jest.mock('../install-headless.js', () => ({
  findRepoRoot: jest.fn(),
}));

import { installCliCommand } from '../install-cli';
import { installCliOnRemote } from '../../lib/remote-cli-provision';
import { findRepoRoot } from '../install-headless.js';

const mockInstallCliOnRemote = installCliOnRemote as jest.Mock;
const mockFindRepoRoot = findRepoRoot as jest.Mock;

describe('installCliCommand flag wiring', () => {
  it('requires --ssh', () => {
    const opt = installCliCommand.options.find((o) => o.long === '--ssh');
    expect(opt?.required).toBe(true);
  });

  it('exposes --ssh-opts and --force', () => {
    const optNames = installCliCommand.options.map((o) => o.long);
    expect(optNames).toContain('--ssh-opts');
    expect(optNames).toContain('--force');
  });
});

describe('installCliCommand action', () => {
  let logSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;
  let exitSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockFindRepoRoot.mockReturnValue('/repo');
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => undefined as never);
  });

  afterEach(() => {
    logSpy.mockRestore();
    errorSpy.mockRestore();
    exitSpy.mockRestore();
  });

  it('calls installCliOnRemote with the resolved bundle dir and reports success', async () => {
    mockInstallCliOnRemote.mockResolvedValue({
      cliPath: '/home/user/.local/bin/notecove',
    });

    await installCliCommand.parseAsync(['--ssh', 'user@host'], { from: 'user' });

    expect(mockInstallCliOnRemote).toHaveBeenCalledWith({
      sshHost: 'user@host',
      extraSSHOpts: [],
      repoRoot: '/repo',
      force: undefined,
    });
    expect(exitSpy).not.toHaveBeenCalled();
    expect(logSpy.mock.calls.flat().join('\n')).toContain('/home/user/.local/bin/notecove');
  });

  it('passes repoRoot: null (instead of failing) when run outside any monorepo checkout, so an installed CLI can still resolve a release via download', async () => {
    mockFindRepoRoot.mockImplementation(() => {
      throw new Error('Cannot locate repo root (pnpm-workspace.yaml) above /outside');
    });
    mockInstallCliOnRemote.mockResolvedValue({
      cliPath: '/home/user/.local/bin/notecove',
    });

    await installCliCommand.parseAsync(['--ssh', 'user@host'], { from: 'user' });

    expect(mockInstallCliOnRemote).toHaveBeenCalledWith(
      expect.objectContaining({ repoRoot: null })
    );
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it('passes force through from --force', async () => {
    mockInstallCliOnRemote.mockResolvedValue({
      cliPath: '/home/user/.local/bin/notecove',
    });

    await installCliCommand.parseAsync(['--ssh', 'user@host', '--force'], { from: 'user' });

    expect(mockInstallCliOnRemote).toHaveBeenCalledWith(expect.objectContaining({ force: true }));
  });

  it('exits non-zero and prints the error when installCliOnRemote rejects', async () => {
    mockInstallCliOnRemote.mockRejectedValue(new Error('boom'));

    await installCliCommand.parseAsync(['--ssh', 'user@host'], { from: 'user' });

    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(errorSpy.mock.calls.flat().join('\n')).toContain('boom');
  });
});
