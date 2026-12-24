/**
 * Without this step, a fresh headless install crash-loops: `selectHeadlessProfile`
 * (packages/desktop/src/main/headless-profile-selection.ts) throws when the named
 * profile doesn't exist and no TTY is attached (a service-managed start never has one),
 * and systemd/launchd just keep restarting the daemon forever. `ensureRemoteProfileExists`
 * must create the named profile in the remote's profiles.json before the service starts,
 * without ever clobbering profiles already there.
 *
 * It resolves a `ProfileTarget` (`{ name }` or `{ id }`) to the profile's *name* — the
 * daemon's own `--profile` flag only understands names (see
 * `headless-profile-selection.ts`), so id-targeting is purely a provisioning-time
 * convenience that still has to end up producing a name for the service unit.
 */
jest.mock('../../lib/remote-cli-provision.js', () => {
  const actual = jest.requireActual<typeof import('../../lib/remote-cli-provision.js')>(
    '../../lib/remote-cli-provision.js'
  );
  return {
    ...actual,
    sshExec: jest.fn(),
  };
});

import { ensureRemoteProfileExists } from '../ensure-profile.js';
import { sshExec } from '../../lib/remote-cli-provision.js';
import type { ProfilesConfig } from '@notecove/shared';

const mockSshExec = sshExec as jest.Mock;

function decodeWrittenConfig(writeCmd: string): ProfilesConfig {
  const b64Match = writeCmd.match(/printf '%s' '([^']+)' \| base64 -d/);
  expect(b64Match).not.toBeNull();
  return JSON.parse(Buffer.from(b64Match![1], 'base64').toString('utf-8')) as ProfilesConfig;
}

describe('ensureRemoteProfileExists', () => {
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  describe('by name', () => {
    it('creates the named profile when profiles.json does not exist yet on the remote', async () => {
      mockSshExec.mockResolvedValueOnce('MISSING\n'); // cat ... || echo MISSING
      mockSshExec.mockResolvedValueOnce(''); // the write

      const resolvedName = await ensureRemoteProfileExists(
        'user@host',
        [],
        '~/.notecove/headless/data',
        { name: 'default' }
      );

      expect(resolvedName).toBe('default');
      expect(mockSshExec).toHaveBeenCalledTimes(2);
      const readCmd = mockSshExec.mock.calls[0][2] as string;
      expect(readCmd).toContain('~/.notecove/headless/data/profiles.json');

      const writeCmd = mockSshExec.mock.calls[1][2] as string;
      expect(writeCmd).toContain('~/.notecove/headless/data/profiles.json');
      const written = decodeWrittenConfig(writeCmd);
      expect(written.profiles).toHaveLength(1);
      expect(written.profiles[0].name).toBe('default');
      expect(written.profiles[0].id).toBeTruthy();

      // Fresh install (no profiles.json yet) — nothing to warn about mismatching.
      expect(warnSpy).not.toHaveBeenCalled();
    });

    it('is a no-op when a profile with that name already exists', async () => {
      const existing: ProfilesConfig = {
        profiles: [{ id: 'abc123', name: 'default', isDev: false, created: 1, lastUsed: 1 }],
        defaultProfileId: 'abc123',
        skipPicker: false,
      };
      mockSshExec.mockResolvedValueOnce(JSON.stringify(existing));

      const resolvedName = await ensureRemoteProfileExists(
        'user@host',
        [],
        '~/.notecove/headless/data',
        { name: 'default' }
      );

      expect(resolvedName).toBe('default');
      expect(mockSshExec).toHaveBeenCalledTimes(1);
      expect(warnSpy).not.toHaveBeenCalled();
    });

    it('adds the new profile without clobbering an existing, differently-named profile, and warns', async () => {
      const existing: ProfilesConfig = {
        profiles: [{ id: 'other-id', name: 'work', isDev: false, created: 1, lastUsed: 1 }],
        defaultProfileId: 'other-id',
        skipPicker: false,
      };
      mockSshExec.mockResolvedValueOnce(JSON.stringify(existing));
      mockSshExec.mockResolvedValueOnce('');

      const resolvedName = await ensureRemoteProfileExists(
        'user@host',
        [],
        '~/.notecove/headless/data',
        { name: 'default' }
      );

      expect(resolvedName).toBe('default');
      const writeCmd = mockSshExec.mock.calls[1][2] as string;
      const written = decodeWrittenConfig(writeCmd);
      expect(written.profiles.map((p) => p.name).sort()).toEqual(['default', 'work']);
      expect(written.profiles.find((p) => p.name === 'work')?.id).toBe('other-id');

      // Reinstall onto existing data where the requested name doesn't match anything there
      // — warn (not error), since this is very likely the user forgetting --profile-id.
      expect(warnSpy).toHaveBeenCalledTimes(1);
      const warning = warnSpy.mock.calls[0][0] as string;
      expect(warning).toContain('default');
      expect(warning).toContain('work');
      expect(warning).toContain('--profile-id');
    });

    it('also forwards the mismatch warning to onWarning when provided, alongside console.warn', async () => {
      const existing: ProfilesConfig = {
        profiles: [{ id: 'other-id', name: 'work', isDev: false, created: 1, lastUsed: 1 }],
        defaultProfileId: 'other-id',
        skipPicker: false,
      };
      mockSshExec.mockResolvedValueOnce(JSON.stringify(existing));
      mockSshExec.mockResolvedValueOnce('');
      const onWarning = jest.fn();

      await ensureRemoteProfileExists(
        'user@host',
        [],
        '~/.notecove/headless/data',
        { name: 'default' },
        onWarning
      );

      expect(warnSpy).toHaveBeenCalledTimes(1);
      const warning = warnSpy.mock.calls[0][0] as string;
      expect(onWarning).toHaveBeenCalledWith(warning);
    });

    it('does not call onWarning when no mismatch occurs', async () => {
      mockSshExec.mockResolvedValueOnce('MISSING\n');
      mockSshExec.mockResolvedValueOnce('');
      const onWarning = jest.fn();

      await ensureRemoteProfileExists(
        'user@host',
        [],
        '~/.notecove/headless/data',
        { name: 'default' },
        onWarning
      );

      expect(onWarning).not.toHaveBeenCalled();
    });

    it('treats unparseable existing content as empty and creates the profile', async () => {
      mockSshExec.mockResolvedValueOnce('not json at all {{{');
      mockSshExec.mockResolvedValueOnce('');

      await ensureRemoteProfileExists('user@host', [], '~/.notecove/headless/data', {
        name: 'default',
      });

      const writeCmd = mockSshExec.mock.calls[1][2] as string;
      const written = decodeWrittenConfig(writeCmd);
      expect(written.profiles).toHaveLength(1);
      expect(written.profiles[0].name).toBe('default');

      // Unparseable content is treated as a fresh/empty profiles.json, not a mismatch.
      expect(warnSpy).not.toHaveBeenCalled();
    });

    it('warns listing existing profile names when the requested name matches none of them', async () => {
      const existing: ProfilesConfig = {
        profiles: [
          { id: 'a-id', name: 'alice', isDev: false, created: 1, lastUsed: 1 },
          { id: 'b-id', name: 'bob', isDev: false, created: 1, lastUsed: 1 },
        ],
        defaultProfileId: 'a-id',
        skipPicker: false,
      };
      mockSshExec.mockResolvedValueOnce(JSON.stringify(existing));
      mockSshExec.mockResolvedValueOnce('');

      await ensureRemoteProfileExists('user@host', [], '~/.notecove/headless/data', {
        name: 'carol',
      });

      expect(warnSpy).toHaveBeenCalledTimes(1);
      const warning = warnSpy.mock.calls[0][0] as string;
      expect(warning).toContain('carol');
      expect(warning).toContain('alice');
      expect(warning).toContain('bob');

      const writeCmd = mockSshExec.mock.calls[1][2] as string;
      const written = decodeWrittenConfig(writeCmd);
      expect(written.profiles.map((p) => p.name).sort()).toEqual(['alice', 'bob', 'carol']);
    });
  });

  describe('by id', () => {
    it('resolves to the matching profile name without writing anything, and does not warn', async () => {
      const existing: ProfilesConfig = {
        profiles: [
          { id: 'a-id', name: 'alice', isDev: false, created: 1, lastUsed: 1 },
          { id: 'b-id', name: 'bob', isDev: false, created: 1, lastUsed: 1 },
        ],
        defaultProfileId: 'a-id',
        skipPicker: false,
      };
      mockSshExec.mockResolvedValueOnce(JSON.stringify(existing));

      const resolvedName = await ensureRemoteProfileExists(
        'user@host',
        [],
        '~/.notecove/headless/data',
        { id: 'b-id' }
      );

      expect(resolvedName).toBe('bob');
      expect(mockSshExec).toHaveBeenCalledTimes(1); // read only, no write
      expect(warnSpy).not.toHaveBeenCalled();
    });

    it('hard-errors (throws) when no profile with that id exists remotely', async () => {
      const existing: ProfilesConfig = {
        profiles: [{ id: 'a-id', name: 'alice', isDev: false, created: 1, lastUsed: 1 }],
        defaultProfileId: 'a-id',
        skipPicker: false,
      };
      mockSshExec.mockResolvedValueOnce(JSON.stringify(existing));

      await expect(
        ensureRemoteProfileExists('user@host', [], '~/.notecove/headless/data', {
          id: 'missing-id',
        })
      ).rejects.toThrow(/missing-id/);

      expect(mockSshExec).toHaveBeenCalledTimes(1); // read only, no write
      expect(warnSpy).not.toHaveBeenCalled();
    });

    it('hard-errors when no profiles exist on the remote at all', async () => {
      mockSshExec.mockResolvedValueOnce('MISSING\n');

      await expect(
        ensureRemoteProfileExists('user@host', [], '~/.notecove/headless/data', {
          id: 'any-id',
        })
      ).rejects.toThrow(/any-id/);
    });
  });
});
