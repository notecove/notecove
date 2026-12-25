import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

jest.mock('child_process', () => ({
  execFileSync: jest.fn(),
}));

// Signature verification itself is covered end-to-end (real crypto, no mocking) in
// release-signing.test.ts. Mocking it here isolates these tests to download/caching
// behavior, with a couple of exceptions below that explicitly flip the mock to exercise
// the "signature missing/invalid" error paths.
jest.mock('../release-signing', () => ({
  verifyManifestSignatureHybrid: jest.fn(() => true),
}));

import { downloadHeadlessRelease, type HeadlessReleaseManifest } from '../download-release';
import { verifyManifestSignatureHybrid } from '../release-signing';

const mockExecFileSync = execFileSync as jest.Mock;
const mockVerifyManifestSignatureHybrid = verifyManifestSignatureHybrid as jest.Mock;

function sha256(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

interface MockFetchOptions {
  manifestOk?: boolean;
  manifestStatus?: number;
  sigOk?: boolean;
  sigStatus?: number;
  sigText?: string;
  /** Defaults to a 404, matching most servers today (soft rollout — see release-signing.ts). */
  mlDsaSigOk?: boolean;
  mlDsaSigStatus?: number;
  mlDsaSigText?: string;
}

/**
 * Mocks `fetch` to answer the manifest URL and both its `.sig` and `.sig.mldsa65` sidecars.
 * `manifestBody` may be a manifest object (JSON-stringified) or a raw string, so
 * malformed-manifest tests can supply non-JSON or shape-invalid bodies directly.
 */
function mockManifestFetch(
  manifestBody: HeadlessReleaseManifest | string | null,
  opts: MockFetchOptions = {}
): jest.SpyInstance {
  const {
    manifestOk = true,
    manifestStatus = 200,
    sigOk = true,
    sigStatus = 200,
    sigText = 'dummy-signature',
    mlDsaSigOk = false,
    mlDsaSigStatus = 404,
    mlDsaSigText = '',
  } = opts;
  const bodyText =
    typeof manifestBody === 'string' ? manifestBody : JSON.stringify(manifestBody ?? {});

  return jest.spyOn(global, 'fetch').mockImplementation((url: string | URL | Request) => {
    const href = typeof url === 'string' ? url : url instanceof URL ? url.toString() : url.url;
    if (href.endsWith('.sig.mldsa65')) {
      return Promise.resolve({
        ok: mlDsaSigOk,
        status: mlDsaSigStatus,
        text: () => Promise.resolve(mlDsaSigText),
      } as Response);
    }
    if (href.endsWith('.sig')) {
      return Promise.resolve({
        ok: sigOk,
        status: sigStatus,
        text: () => Promise.resolve(sigText),
      } as Response);
    }
    return Promise.resolve({
      ok: manifestOk,
      status: manifestStatus,
      arrayBuffer: () => Promise.resolve(new TextEncoder().encode(bodyText).buffer),
    } as Response);
  });
}

describe('downloadHeadlessRelease', () => {
  let cacheRoot: string;
  const target = { platform: 'linux' as const, arch: 'x64' as const };

  const validManifest: HeadlessReleaseManifest = {
    version: '1.4.0',
    releaseDate: '2026-11-10T00:00:00.000Z',
    platforms: {
      'linux-x64': {
        file: 'notecove-headless-1.4.0-linux-x64.tar.gz',
        size: 19,
        sha256: sha256('fake tarball bytes'),
      },
    },
  };

  beforeEach(() => {
    jest.resetAllMocks();
    mockVerifyManifestSignatureHybrid.mockReturnValue(true);
    cacheRoot = mkdtempSync(join(tmpdir(), 'nc-headless-cache-'));
  });

  afterEach(() => {
    rmSync(cacheRoot, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  function mockSuccessfulDownload(tarballContent: string): void {
    mockExecFileSync.mockImplementation((cmd: string, args: string[]) => {
      if (cmd === 'curl') {
        const outIdx = args.indexOf('-o');
        writeFileSync(args[outIdx + 1], tarballContent);
        return Buffer.from('');
      }
      if (cmd === 'tar' && args.includes('-tzf')) {
        return 'notecove-headless\n';
      }
      if (cmd === 'tar' && args.includes('-xzf')) {
        const cIdx = args.indexOf('-C');
        const destDir = args[cIdx + 1];
        mkdirSync(destDir, { recursive: true });
        writeFileSync(join(destDir, 'notecove-headless'), 'extracted binary');
        return Buffer.from('');
      }
      return Buffer.from('');
    });
  }

  it('returns the cached dir without any network call if already downloaded', async () => {
    const destDir = join(cacheRoot, '1.4.0', 'linux-x64');
    mkdirSync(destDir, { recursive: true });
    writeFileSync(join(destDir, '.download-complete'), '');

    const fetchSpy = jest.spyOn(global, 'fetch');

    const result = await downloadHeadlessRelease(cacheRoot, '1.4.0', target);

    expect(result).toBe(destDir);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockExecFileSync).not.toHaveBeenCalled();
  });

  it('does not treat a directory with only a binary (no completion sentinel) as cached', async () => {
    // A directory left over from a killed/partial process — must not be mistaken for a
    // complete cache entry even though the binary file exists.
    const destDir = join(cacheRoot, '1.4.0', 'linux-x64');
    mkdirSync(destDir, { recursive: true });
    writeFileSync(join(destDir, 'notecove-headless'), 'partial');

    mockManifestFetch(validManifest);
    mockSuccessfulDownload('fake tarball bytes');

    const result = await downloadHeadlessRelease(cacheRoot, '1.4.0', target);

    expect(result).toBe(destDir);
    expect(mockExecFileSync).toHaveBeenCalledWith('curl', expect.anything(), expect.anything());
  });

  it('downloads, verifies checksum, and extracts a matching release', async () => {
    mockManifestFetch(validManifest);
    mockSuccessfulDownload('fake tarball bytes');

    const result = await downloadHeadlessRelease(cacheRoot, '1.4.0', target);

    expect(result).toBe(join(cacheRoot, '1.4.0', 'linux-x64'));
    expect(existsSync(join(result!, '.download-complete'))).toBe(true);
    expect(mockExecFileSync).toHaveBeenCalledWith(
      'curl',
      expect.arrayContaining([
        '-o',
        expect.anything(),
        'https://notecove.io/updates/headless/notecove-headless-1.4.0-linux-x64.tar.gz',
      ]),
      expect.anything()
    );
  });

  it('throws on a checksum mismatch instead of silently falling back', async () => {
    mockManifestFetch({
      version: '1.4.0',
      releaseDate: '2026-11-10T00:00:00.000Z',
      platforms: {
        'linux-x64': {
          file: 'notecove-headless-1.4.0-linux-x64.tar.gz',
          size: 10,
          sha256: 'deadbeef'.repeat(8),
        },
      },
    });
    mockSuccessfulDownload('actual bytes that do not match the checksum');

    await expect(downloadHeadlessRelease(cacheRoot, '1.4.0', target)).rejects.toThrow(
      /checksum mismatch/i
    );
    expect(mockExecFileSync).not.toHaveBeenCalledWith('tar', expect.anything(), expect.anything());
    // A failed attempt leaves nothing behind that a later retry could mistake as cached.
    expect(existsSync(join(cacheRoot, '1.4.0', 'linux-x64'))).toBe(false);
  });

  it('retries successfully after a prior checksum-mismatch failure', async () => {
    mockManifestFetch({
      version: '1.4.0',
      releaseDate: '2026-11-10T00:00:00.000Z',
      platforms: {
        'linux-x64': { file: 'bad.tar.gz', size: 10, sha256: 'deadbeef'.repeat(8) },
      },
    });
    mockSuccessfulDownload('bytes that do not match');
    await expect(downloadHeadlessRelease(cacheRoot, '1.4.0', target)).rejects.toThrow();

    mockManifestFetch(validManifest);
    mockSuccessfulDownload('fake tarball bytes');
    const result = await downloadHeadlessRelease(cacheRoot, '1.4.0', target);

    expect(result).toBe(join(cacheRoot, '1.4.0', 'linux-x64'));
  });

  it('propagates the error when curl fails, and cleans up its temp directory', async () => {
    mockManifestFetch(validManifest);
    mockExecFileSync.mockImplementation((cmd: string) => {
      if (cmd === 'curl') {
        throw new Error('curl: connection refused');
      }
      return Buffer.from('');
    });

    await expect(downloadHeadlessRelease(cacheRoot, '1.4.0', target)).rejects.toThrow(
      /connection refused/
    );
    expect(existsSync(join(cacheRoot, '1.4.0', 'linux-x64'))).toBe(false);
  });

  it('propagates the error when tar extraction fails', async () => {
    mockManifestFetch(validManifest);
    mockExecFileSync.mockImplementation((cmd: string, args: string[]) => {
      if (cmd === 'curl') {
        const outIdx = args.indexOf('-o');
        writeFileSync(args[outIdx + 1], 'fake tarball bytes');
        return Buffer.from('');
      }
      if (cmd === 'tar' && args.includes('-tzf')) {
        return 'notecove-headless\n';
      }
      if (cmd === 'tar' && args.includes('-xzf')) {
        throw new Error('tar: unexpected end of file');
      }
      return Buffer.from('');
    });

    await expect(downloadHeadlessRelease(cacheRoot, '1.4.0', target)).rejects.toThrow(
      /unexpected end of file/
    );
    expect(existsSync(join(cacheRoot, '1.4.0', 'linux-x64'))).toBe(false);
  });

  it('refuses to extract a tarball containing an unsafe (path-traversal) entry', async () => {
    mockManifestFetch(validManifest);
    mockExecFileSync.mockImplementation((cmd: string, args: string[]) => {
      if (cmd === 'curl') {
        const outIdx = args.indexOf('-o');
        writeFileSync(args[outIdx + 1], 'fake tarball bytes');
        return Buffer.from('');
      }
      if (cmd === 'tar' && args.includes('-tzf')) {
        return 'notecove-headless\n../../etc/passwd\n';
      }
      return Buffer.from('');
    });

    await expect(downloadHeadlessRelease(cacheRoot, '1.4.0', target)).rejects.toThrow(
      /unsafe tar entry/i
    );
    expect(mockExecFileSync).not.toHaveBeenCalledWith(
      'tar',
      expect.arrayContaining(['-xzf']),
      expect.anything()
    );
  });

  it('returns null when the manifest version does not match the requested version', async () => {
    mockManifestFetch({
      version: '1.3.0',
      releaseDate: '2026-10-01T00:00:00.000Z',
      platforms: { 'linux-x64': { file: 'x.tar.gz', size: 1, sha256: 'a' } },
    });

    const result = await downloadHeadlessRelease(cacheRoot, '1.4.0', target);

    expect(result).toBeNull();
    expect(mockExecFileSync).not.toHaveBeenCalled();
  });

  it('returns null when the manifest has no entry for the requested target', async () => {
    mockManifestFetch({
      version: '1.4.0',
      releaseDate: '2026-11-10T00:00:00.000Z',
      platforms: { 'darwin-arm64': { file: 'x.tar.gz', size: 1, sha256: 'a' } },
    });

    const result = await downloadHeadlessRelease(cacheRoot, '1.4.0', target);

    expect(result).toBeNull();
    expect(mockExecFileSync).not.toHaveBeenCalled();
  });

  it('returns null (no throw) when the manifest fetch fails outright', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('network down'));

    const result = await downloadHeadlessRelease(cacheRoot, '1.4.0', target);

    expect(result).toBeNull();
  });

  it('returns null when the manifest request responds with a non-ok status', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue({ ok: false, status: 404 } as Response);

    const result = await downloadHeadlessRelease(cacheRoot, '1.4.0', target);

    expect(result).toBeNull();
  });

  it('throws when the manifest signature cannot be fetched', async () => {
    mockManifestFetch(validManifest, { sigOk: false, sigStatus: 500 });

    await expect(downloadHeadlessRelease(cacheRoot, '1.4.0', target)).rejects.toThrow(/signature/i);
  });

  it('throws when the manifest signature is invalid, without trusting its checksums', async () => {
    mockManifestFetch(validManifest);
    mockVerifyManifestSignatureHybrid.mockReturnValue(false);

    await expect(downloadHeadlessRelease(cacheRoot, '1.4.0', target)).rejects.toThrow(
      /signature verification failed/i
    );
    expect(mockExecFileSync).not.toHaveBeenCalled();
  });

  it('verifies with the ml-dsa sidecar signature when the server publishes one', async () => {
    mockManifestFetch(validManifest, {
      mlDsaSigOk: true,
      mlDsaSigStatus: 200,
      mlDsaSigText: 'dummy-mldsa-signature',
    });
    mockSuccessfulDownload('fake tarball bytes');

    const result = await downloadHeadlessRelease(cacheRoot, '1.4.0', target);

    expect(result).toBe(join(cacheRoot, '1.4.0', 'linux-x64'));
    expect(mockVerifyManifestSignatureHybrid).toHaveBeenCalledWith(
      expect.any(Buffer),
      'dummy-signature',
      'dummy-mldsa-signature'
    );
  });

  it('throws when an ml-dsa sidecar is present but fails verification (fail closed)', async () => {
    mockManifestFetch(validManifest, {
      mlDsaSigOk: true,
      mlDsaSigStatus: 200,
      mlDsaSigText: 'bad-mldsa-signature',
    });
    mockVerifyManifestSignatureHybrid.mockReturnValue(false);

    await expect(downloadHeadlessRelease(cacheRoot, '1.4.0', target)).rejects.toThrow(
      /signature verification failed/i
    );
    expect(mockExecFileSync).not.toHaveBeenCalled();
  });

  it('falls back to ed25519-only verification and warns when the ml-dsa sidecar is absent (404)', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockManifestFetch(validManifest); // defaults: ml-dsa sidecar 404 (absent)
    mockSuccessfulDownload('fake tarball bytes');

    const result = await downloadHeadlessRelease(cacheRoot, '1.4.0', target);

    expect(result).toBe(join(cacheRoot, '1.4.0', 'linux-x64'));
    expect(mockVerifyManifestSignatureHybrid).toHaveBeenCalledWith(
      expect.any(Buffer),
      'dummy-signature',
      undefined
    );
    expect(warnSpy).toHaveBeenCalledWith(expect.stringMatching(/ml-dsa|post-quantum/i));
    warnSpy.mockRestore();
  });

  it('throws when the ml-dsa sidecar fetch fails with a non-404 status (not merely absent)', async () => {
    mockManifestFetch(validManifest, { mlDsaSigOk: false, mlDsaSigStatus: 500 });

    await expect(downloadHeadlessRelease(cacheRoot, '1.4.0', target)).rejects.toThrow(/ml-dsa/i);
    expect(mockExecFileSync).not.toHaveBeenCalled();
  });

  it('throws when the manifest body is not valid JSON despite a valid signature', async () => {
    mockManifestFetch('this is not json');

    await expect(downloadHeadlessRelease(cacheRoot, '1.4.0', target)).rejects.toThrow(
      /not valid JSON/i
    );
  });

  it('throws when the manifest has an unexpected shape despite a valid signature', async () => {
    mockManifestFetch('{"version":"1.4.0"}');

    await expect(downloadHeadlessRelease(cacheRoot, '1.4.0', target)).rejects.toThrow(
      /unexpected shape/i
    );
  });

  it('uses a custom base URL for the manifest, signature, and tarball', async () => {
    mockManifestFetch(validManifest, { manifestStatus: 200 });
    mockSuccessfulDownload('fake tarball bytes');

    await downloadHeadlessRelease(cacheRoot, '1.4.0', target, 'https://example.test/headless');

    expect(fetch).toHaveBeenCalledWith(
      'https://example.test/headless/headless-latest.json',
      expect.anything()
    );
    expect(fetch).toHaveBeenCalledWith(
      'https://example.test/headless/headless-latest.json.sig',
      expect.anything()
    );
    expect(mockExecFileSync).toHaveBeenCalledWith(
      'curl',
      expect.arrayContaining([
        '-o',
        expect.anything(),
        'https://example.test/headless/notecove-headless-1.4.0-linux-x64.tar.gz',
      ]),
      expect.anything()
    );
  });

  it('normalizes a base URL with a trailing slash', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue({ ok: false, status: 404 } as Response);

    await downloadHeadlessRelease(cacheRoot, '1.4.0', target, 'https://example.test/headless/');

    expect(fetch).toHaveBeenCalledWith(
      'https://example.test/headless/headless-latest.json',
      expect.anything()
    );
  });
});
