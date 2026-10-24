/**
 * I1: `notecove link --config <file>` schema parsing (Phase I, multi-SD support).
 *
 * Pure validation of an already-`JSON.parse`d value — no filesystem access — so these
 * stay fast. `loadLinkConfigFile`'s thin file-reading wrapper gets its own small test
 * using a real temp file, since that part IS filesystem-dependent and cheap either way.
 */

import * as fsSync from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseLinkConfig, loadLinkConfigFile, type LinkConfigFile } from '../link-config';

describe('parseLinkConfig', () => {
  it('parses a single SD with a single local destination', () => {
    const config: LinkConfigFile = parseLinkConfig({
      sds: [
        {
          sdId: 'sd-1',
          root: '/sds/sd-1',
          destinations: [{ type: 'local', path: '/copies/sd-1' }],
        },
      ],
    });
    expect(config).toEqual({
      sds: [
        {
          sdId: 'sd-1',
          root: '/sds/sd-1',
          dbPath: undefined,
          secretEnvVar: undefined,
          destinations: [{ type: 'local', path: '/copies/sd-1', dbPath: undefined }],
        },
      ],
    });
  });

  it('parses multiple SDs with disjoint destination sets, mixing ssh and local transports', () => {
    const config = parseLinkConfig({
      sds: [
        {
          sdId: 'sd-main',
          root: '/sds/main',
          destinations: [{ type: 'local', path: '/Volumes/icloud/main' }],
        },
        {
          sdId: 'sd-backup',
          root: '/sds/backup',
          secretEnvVar: 'BACKUP_SD_PASSPHRASE',
          destinations: [
            { type: 'ssh', host: 'backup-host', remoteRoot: '/remote/backup' },
            { type: 'local', path: '/copies/backup-2' },
          ],
        },
      ],
    });
    expect(config.sds).toHaveLength(2);
    expect(config.sds[0].sdId).toBe('sd-main');
    expect(config.sds[1].destinations).toHaveLength(2);
    expect(config.sds[1].destinations[0]).toEqual({
      type: 'ssh',
      host: 'backup-host',
      remoteRoot: '/remote/backup',
      remoteSdId: undefined,
      remoteDbPath: undefined,
    });
  });

  it('fills in optional ssh/local fields with explicit undefined when omitted', () => {
    const config = parseLinkConfig({
      sds: [
        {
          sdId: 'sd-1',
          root: '/sds/sd-1',
          destinations: [{ type: 'ssh', host: 'h1', remoteRoot: '/r1', remoteSdId: 'other-id' }],
        },
      ],
    });
    expect(config.sds[0].destinations[0]).toEqual({
      type: 'ssh',
      host: 'h1',
      remoteRoot: '/r1',
      remoteSdId: 'other-id',
      remoteDbPath: undefined,
    });
  });

  it('rejects a config with no sds at all', () => {
    expect(() => parseLinkConfig({ sds: [] })).toThrow(/at least one/i);
  });

  it('rejects a config that is not an object', () => {
    expect(() => parseLinkConfig(null)).toThrow(/object/i);
    expect(() => parseLinkConfig('not json')).toThrow(/object/i);
  });

  it('rejects a duplicate sdId within the same config file', () => {
    expect(() =>
      parseLinkConfig({
        sds: [
          { sdId: 'dup', root: '/a', destinations: [{ type: 'local', path: '/b' }] },
          { sdId: 'dup', root: '/c', destinations: [{ type: 'local', path: '/d' }] },
        ],
      })
    ).toThrow(/duplicate.*dup/i);
  });

  it('rejects an SD entry with no destinations', () => {
    expect(() =>
      parseLinkConfig({ sds: [{ sdId: 'sd-1', root: '/a', destinations: [] }] })
    ).toThrow(/destination/i);
  });

  it('rejects an SD entry missing sdId or root', () => {
    expect(() =>
      parseLinkConfig({
        sds: [{ root: '/a', destinations: [{ type: 'local', path: '/b' }] }],
      })
    ).toThrow(/sdId/);
    expect(() =>
      parseLinkConfig({
        sds: [{ sdId: 'sd-1', destinations: [{ type: 'local', path: '/b' }] }],
      })
    ).toThrow(/root/);
  });

  it('rejects a destination with an unknown type', () => {
    expect(() =>
      parseLinkConfig({
        sds: [{ sdId: 'sd-1', root: '/a', destinations: [{ type: 'ftp', path: '/b' }] }],
      })
    ).toThrow(/type/i);
  });

  it('rejects a local destination missing path', () => {
    expect(() =>
      parseLinkConfig({
        sds: [{ sdId: 'sd-1', root: '/a', destinations: [{ type: 'local' }] }],
      })
    ).toThrow(/path/i);
  });

  it('rejects an ssh destination missing host or remoteRoot', () => {
    expect(() =>
      parseLinkConfig({
        sds: [{ sdId: 'sd-1', root: '/a', destinations: [{ type: 'ssh', remoteRoot: '/r' }] }],
      })
    ).toThrow(/host/i);
    expect(() =>
      parseLinkConfig({
        sds: [{ sdId: 'sd-1', root: '/a', destinations: [{ type: 'ssh', host: 'h' }] }],
      })
    ).toThrow(/remoteRoot/i);
  });

  it('never accepts an inline secret value in the config (no such field exists)', () => {
    // There is deliberately no `secret`/`passphrase` field in the schema — only
    // `secretEnvVar`, which names an env var rather than carrying a value. A config
    // author trying to embed a literal secret gets a clear parse rejection instead of
    // silent acceptance.
    expect(() =>
      parseLinkConfig({
        sds: [
          {
            sdId: 'sd-1',
            root: '/a',
            secret: 'literal-passphrase',
            destinations: [{ type: 'local', path: '/b' }],
          },
        ],
      })
    ).toThrow(/secret/i);
  });
});

describe('loadLinkConfigFile', () => {
  let dir: string;

  beforeEach(() => {
    dir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'nc-link-config-'));
  });

  afterEach(() => {
    fsSync.rmSync(dir, { recursive: true, force: true });
  });

  it('reads and parses a real config file from disk', () => {
    const file = path.join(dir, 'link-config.json');
    fsSync.writeFileSync(
      file,
      JSON.stringify({
        sds: [{ sdId: 'sd-1', root: '/a', destinations: [{ type: 'local', path: '/b' }] }],
      })
    );
    const config = loadLinkConfigFile(file);
    expect(config.sds[0].sdId).toBe('sd-1');
  });

  it('wraps a JSON syntax error with the file path', () => {
    const file = path.join(dir, 'bad.json');
    fsSync.writeFileSync(file, '{ not valid json');
    expect(() => loadLinkConfigFile(file)).toThrow(
      new RegExp(file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    );
  });
});
