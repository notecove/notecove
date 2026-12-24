import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  existsSync,
  statSync,
  readdirSync,
  readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { writeVerifyBundle, type VerifyBundleInput } from '../verify-bundle';
import { UnsafePathError } from '../path-safety';
import type { SdManifest } from '../sd-manifest';
import type { SdStatusReport } from '../link-status';

describe('writeVerifyBundle (gh#111 Phase 5)', () => {
  let workDir: string;
  let outputDir: string;

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), 'nc-verify-bundle-'));
    outputDir = join(workDir, 'bundles');
  });

  afterEach(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  function localManifest(): SdManifest {
    return {
      files: [
        { path: 'notes/a.json', size: 10 },
        { path: 'notes/b.json', size: 20 },
      ],
      dirs: ['notes/some-note/attachments'],
    };
  }

  function remoteManifest(): SdManifest {
    return {
      files: [
        { path: 'notes/a.json', size: 999 }, // changed
        { path: 'notes/c.json', size: 5 }, // added (present only remotely)
      ],
      dirs: ['notes/some-note/attachments'],
    };
  }

  function watermarks(peerInstanceId: string): SdStatusReport {
    return {
      sdId: 'sd-1',
      key: { state: 'unencrypted' },
      destinations: [{ peerInstanceId, activitySeq: 42, deletionSeq: 7, updatedAt: 123 }],
    };
  }

  function buildInput(overrides: Partial<VerifyBundleInput> = {}): VerifyBundleInput {
    return {
      sdId: 'sd-1',
      diff: {
        added: ['notes/c.json'],
        removed: ['notes/b.json'],
        changed: ['notes/a.json'],
      },
      localManifest: localManifest(),
      remoteManifest: remoteManifest(),
      localWatermarks: watermarks('remote-instance'),
      remoteWatermarks: watermarks('local-instance'),
      localCrdtHealth: JSON.stringify({ findings: [], ok: true, side: 'local' }),
      remoteCrdtHealth: JSON.stringify({ findings: [], ok: true, side: 'remote' }),
      readLocalFile: (path: string) => {
        if (path === 'notes/a.json')
          return Promise.resolve(new TextEncoder().encode('local-a-content'));
        if (path === 'notes/b.json')
          return Promise.resolve(new TextEncoder().encode('local-b-content'));
        throw new Error(`unexpected local read: ${path}`);
      },
      readRemoteFile: (path: string) => {
        if (path === 'notes/a.json')
          return Promise.resolve(new TextEncoder().encode('remote-a-content'));
        if (path === 'notes/c.json')
          return Promise.resolve(new TextEncoder().encode('remote-c-content'));
        throw new Error(`unexpected remote read: ${path}`);
      },
      outputDir,
      now: () => new Date('2026-12-03T10:00:00.000Z'),
      ...overrides,
    };
  }

  function extract(bundlePath: string): string {
    const extractDir = join(workDir, 'extracted');
    mkdirSync(extractDir, { recursive: true });
    execFileSync('tar', ['-xzf', basename(bundlePath), '-C', extractDir], {
      cwd: dirname(bundlePath),
    });
    return extractDir;
  }

  it('produces a non-empty .tar.gz under outputDir', async () => {
    const result = await writeVerifyBundle(buildInput());

    expect(existsSync(result.bundlePath)).toBe(true);
    expect(dirname(result.bundlePath)).toBe(outputDir);
    expect(statSync(result.bundlePath).size).toBeGreaterThan(0);
  });

  it('cleans up its staging directory, leaving only the finished tarball in outputDir', async () => {
    const result = await writeVerifyBundle(buildInput());

    const entries = readdirSync(outputDir);
    expect(entries).toEqual([basename(result.bundlePath)]);
  });

  it("writes diff-report.json with the mismatched paths and both sides' manifest entries", async () => {
    const result = await writeVerifyBundle(buildInput());
    const dir = extract(result.bundlePath);

    const report = JSON.parse(readFileSync(join(dir, 'diff-report.json'), 'utf-8'));

    expect(report.added).toEqual(['notes/c.json']);
    expect(report.removed).toEqual(['notes/b.json']);
    expect(report.changed).toEqual(['notes/a.json']);
    expect(report.entries['notes/a.json'].local).toEqual({ path: 'notes/a.json', size: 10 });
    expect(report.entries['notes/a.json'].remote).toEqual({ path: 'notes/a.json', size: 999 });
    expect(report.entries['notes/b.json'].local).toEqual({ path: 'notes/b.json', size: 20 });
    expect(report.entries['notes/b.json'].remote).toBeNull();
    expect(report.entries['notes/c.json'].local).toBeNull();
    expect(report.entries['notes/c.json'].remote).toEqual({ path: 'notes/c.json', size: 5 });
  });

  it('writes local-watermarks.json and remote-watermarks.json verbatim', async () => {
    const input = buildInput();
    const result = await writeVerifyBundle(input);
    const dir = extract(result.bundlePath);

    expect(JSON.parse(readFileSync(join(dir, 'local-watermarks.json'), 'utf-8'))).toEqual(
      input.localWatermarks
    );
    expect(JSON.parse(readFileSync(join(dir, 'remote-watermarks.json'), 'utf-8'))).toEqual(
      input.remoteWatermarks
    );
  });

  it('writes local-crdt-health.json and remote-crdt-health.json verbatim', async () => {
    const input = buildInput();
    const result = await writeVerifyBundle(input);
    const dir = extract(result.bundlePath);

    expect(readFileSync(join(dir, 'local-crdt-health.json'), 'utf-8')).toBe(input.localCrdtHealth);
    expect(readFileSync(join(dir, 'remote-crdt-health.json'), 'utf-8')).toBe(
      input.remoteCrdtHealth
    );
  });

  it('writes local-file-listing.txt and remote-file-listing.txt covering every manifest entry', async () => {
    const result = await writeVerifyBundle(buildInput());
    const dir = extract(result.bundlePath);

    const localListing = readFileSync(join(dir, 'local-file-listing.txt'), 'utf-8');
    const remoteListing = readFileSync(join(dir, 'remote-file-listing.txt'), 'utf-8');

    expect(localListing).toContain('notes/a.json\t10');
    expect(localListing).toContain('notes/b.json\t20');
    expect(localListing).toContain('notes/some-note/attachments/');
    expect(remoteListing).toContain('notes/a.json\t999');
    expect(remoteListing).toContain('notes/c.json\t5');
  });

  it('bundles ONLY the mismatched paths’ bytes under mismatched-content/, split by side, never a full SD copy', async () => {
    const result = await writeVerifyBundle(buildInput());
    const dir = extract(result.bundlePath);

    expect(readFileSync(join(dir, 'mismatched-content/local/notes/a.json'), 'utf-8')).toBe(
      'local-a-content'
    );
    expect(readFileSync(join(dir, 'mismatched-content/remote/notes/a.json'), 'utf-8')).toBe(
      'remote-a-content'
    );
    expect(readFileSync(join(dir, 'mismatched-content/local/notes/b.json'), 'utf-8')).toBe(
      'local-b-content'
    );
    expect(readFileSync(join(dir, 'mismatched-content/remote/notes/c.json'), 'utf-8')).toBe(
      'remote-c-content'
    );

    // notes/b.json has no remote copy (it was removed), notes/c.json has no local copy
    // (it was added) -- the absent side must not appear at all.
    expect(existsSync(join(dir, 'mismatched-content/remote/notes/b.json'))).toBe(false);
    expect(existsSync(join(dir, 'mismatched-content/local/notes/c.json'))).toBe(false);

    // Nothing outside the diff: both manifests describe only a/b/c, so this is a weak
    // check by itself, but it guards against a future regression that walks the whole
    // manifest instead of just the diff.
    const allContentFiles: string[] = [];
    const walk = (d: string): void => {
      for (const entry of readdirSync(d, { withFileTypes: true })) {
        const full = join(d, entry.name);
        if (entry.isDirectory()) walk(full);
        else allContentFiles.push(full);
      }
    };
    walk(join(dir, 'mismatched-content'));
    expect(allContentFiles).toHaveLength(4);
  });

  it('rejects a diff containing a path-traversal mismatched path, before writing anything outside the stage dir (gh#111 code review: path traversal)', async () => {
    const evilPath = '../../etc/evil';
    const input = buildInput({
      diff: { added: [evilPath], removed: [], changed: [] },
      localManifest: { files: [], dirs: [] },
      remoteManifest: { files: [{ path: evilPath, size: 3 }], dirs: [] },
      readRemoteFile: (path: string) => {
        if (path === evilPath) return Promise.resolve(new TextEncoder().encode('pwn'));
        throw new Error(`unexpected remote read: ${path}`);
      },
    });

    await expect(writeVerifyBundle(input)).rejects.toThrow(UnsafePathError);

    // Nothing should have escaped workDir (the traversal target would land here).
    expect(existsSync(join(workDir, '..', 'etc', 'evil'))).toBe(false);
    expect(readdirSync(outputDir)).toEqual([]);
  });

  it('never calls readLocalFile/readRemoteFile for a path that is not in the diff', async () => {
    const readLocalFile = jest.fn((path: string) => {
      if (path === 'notes/a.json')
        return Promise.resolve(new TextEncoder().encode('local-a-content'));
      if (path === 'notes/b.json')
        return Promise.resolve(new TextEncoder().encode('local-b-content'));
      throw new Error(`unexpected local read: ${path}`);
    });
    const readRemoteFile = jest.fn((path: string) => {
      if (path === 'notes/a.json')
        return Promise.resolve(new TextEncoder().encode('remote-a-content'));
      if (path === 'notes/c.json')
        return Promise.resolve(new TextEncoder().encode('remote-c-content'));
      throw new Error(`unexpected remote read: ${path}`);
    });

    await writeVerifyBundle(buildInput({ readLocalFile, readRemoteFile }));

    expect(readLocalFile).toHaveBeenCalledTimes(2);
    expect(readRemoteFile).toHaveBeenCalledTimes(2);
  });
});
