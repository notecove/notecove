/**
 * Without this step, a fresh headless install crash-loops: `selectHeadlessProfile`
 * (packages/desktop/src/main/headless-profile-selection.ts) throws when the named
 * profile doesn't exist and no TTY is attached (a service-managed start never has one),
 * and systemd/launchd just keep restarting the daemon forever. `ensureRemoteProfileExists`
 * must create the named profile in the remote's profiles.json before the service starts,
 * without ever clobbering profiles already there.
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
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('creates the named profile when profiles.json does not exist yet on the remote', async () => {
    mockSshExec.mockResolvedValueOnce('MISSING\n'); // cat ... || echo MISSING
    mockSshExec.mockResolvedValueOnce(''); // the write

    await ensureRemoteProfileExists('user@host', [], '~/.notecove/headless/data', 'default');

    expect(mockSshExec).toHaveBeenCalledTimes(2);
    const readCmd = mockSshExec.mock.calls[0][2] as string;
    expect(readCmd).toContain('~/.notecove/headless/data/profiles.json');

    const writeCmd = mockSshExec.mock.calls[1][2] as string;
    expect(writeCmd).toContain('~/.notecove/headless/data/profiles.json');
    const written = decodeWrittenConfig(writeCmd);
    expect(written.profiles).toHaveLength(1);
    expect(written.profiles[0].name).toBe('default');
    expect(written.profiles[0].id).toBeTruthy();
  });

  it('is a no-op when a profile with that name already exists', async () => {
    const existing: ProfilesConfig = {
      profiles: [{ id: 'abc123', name: 'default', isDev: false, created: 1, lastUsed: 1 }],
      defaultProfileId: 'abc123',
      skipPicker: false,
    };
    mockSshExec.mockResolvedValueOnce(JSON.stringify(existing));

    await ensureRemoteProfileExists('user@host', [], '~/.notecove/headless/data', 'default');

    expect(mockSshExec).toHaveBeenCalledTimes(1);
  });

  it('adds the new profile without clobbering an existing, differently-named profile', async () => {
    const existing: ProfilesConfig = {
      profiles: [{ id: 'other-id', name: 'work', isDev: false, created: 1, lastUsed: 1 }],
      defaultProfileId: 'other-id',
      skipPicker: false,
    };
    mockSshExec.mockResolvedValueOnce(JSON.stringify(existing));
    mockSshExec.mockResolvedValueOnce('');

    await ensureRemoteProfileExists('user@host', [], '~/.notecove/headless/data', 'default');

    const writeCmd = mockSshExec.mock.calls[1][2] as string;
    const written = decodeWrittenConfig(writeCmd);
    expect(written.profiles.map((p) => p.name).sort()).toEqual(['default', 'work']);
    expect(written.profiles.find((p) => p.name === 'work')?.id).toBe('other-id');
  });

  it('treats unparseable existing content as empty and creates the profile', async () => {
    mockSshExec.mockResolvedValueOnce('not json at all {{{');
    mockSshExec.mockResolvedValueOnce('');

    await ensureRemoteProfileExists('user@host', [], '~/.notecove/headless/data', 'default');

    const writeCmd = mockSshExec.mock.calls[1][2] as string;
    const written = decodeWrittenConfig(writeCmd);
    expect(written.profiles).toHaveLength(1);
    expect(written.profiles[0].name).toBe('default');
  });
});
