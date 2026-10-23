/**
 * Tests for serve-remote-cli.ts
 *
 * Covers:
 * - findLocalBundlePath: locates dist-bundle/cli.cjs from the running process's __dirname
 *
 * Remote detection/install primitives (findRemoteCli, checkRemoteNodeVersion,
 * installRemoteCli, translateSshOptsForScp) live in and are tested by
 * `../../lib/__tests__/remote-cli-provision.test.ts`.
 */
import { existsSync } from 'fs';

jest.mock('fs', () => ({
  existsSync: jest.fn(),
}));

import { findLocalBundlePath } from '../serve-remote-cli';
import { CLI_VERSION } from '../../version';
import * as nodePath from 'path';

// ─── CLI_VERSION ─────────────────────────────────────────────────────────────

describe('CLI_VERSION', () => {
  it('is a semver string', () => {
    expect(CLI_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

// ─── findLocalBundlePath ─────────────────────────────────────────────────────

describe('findLocalBundlePath', () => {
  it('finds bundle in same directory (production mode: dist-bundle/)', () => {
    (existsSync as jest.Mock).mockImplementation(
      (p: string) => p === nodePath.resolve('/fake/dist-bundle/cli.cjs')
    );
    const result = findLocalBundlePath('/fake/dist-bundle');
    expect(result).toBe(nodePath.resolve('/fake/dist-bundle/cli.cjs'));
  });

  it('finds bundle two levels up from searchDir (dev mode: dist/commands/)', () => {
    (existsSync as jest.Mock).mockImplementation(
      (p: string) => p === nodePath.resolve('/fake/dist-bundle/cli.cjs')
    );
    const result = findLocalBundlePath('/fake/dist/commands');
    expect(result).toBe(nodePath.resolve('/fake/dist-bundle/cli.cjs'));
  });

  it('throws a descriptive error if bundle not found in any candidate', () => {
    (existsSync as jest.Mock).mockReturnValue(false);
    expect(() => findLocalBundlePath('/nonexistent')).toThrow('Cannot locate notecove CLI bundle');
  });
});
