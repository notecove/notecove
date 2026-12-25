/**
 * Resolves a pre-built headless release for `target` by downloading it from
 * notecove.io, so `notecove install-headless` works for an installed CLI with no
 * monorepo checkout at all — the local-build-dir cache (build-release.ts's
 * `resolveLocalBuildDir`) and build-on-demand (`buildHeadlessRelease`) both require a
 * repo checkout (and, for build-on-demand, podman/Xcode); this does not.
 *
 * Caches extracted releases under `~/.notecove/headless-cache/{version}/{platform}-
 * {arch}/` (see `defaultHeadlessCacheDir`), independent of any repo root. A cache hit is
 * gated on a `.download-complete` sentinel file inside that directory, not mere
 * directory/binary existence: the directory is built under a private per-process temp
 * name (`{cacheRoot}/.{version}-{key}-{pid}-{random}/`) and only renamed into place —
 * via a single atomic `rename` — after extraction AND checksum verification succeed. So
 * two concurrent installs for the same version/target never see or extract into each
 * other's half-finished work, and a reader only ever sees either the previous complete
 * cache entry or the new one, never a partial one.
 *
 * Only ever resolves a release matching the running CLI's own exact version — a dev
 * build between releases, or a target the manifest doesn't (yet) list, returns null so
 * the caller can fall back to build-on-demand or a clear "pass --binary" error. A
 * mismatched checksum, a missing/invalid manifest signature, or a malformed manifest, by
 * contrast, are never silently swallowed into a fallback — they throw, since each of
 * those means a tampered/corrupted download or a broken publish, not merely an
 * unavailable one.
 *
 * The manifest (`headless-latest.json`) is signed (see `release-signing.ts`) and its
 * signature is verified BEFORE any of its checksums are trusted — otherwise an attacker
 * able to tamper with (or MITM) the update server could simply publish a manifest whose
 * checksums match a tampered tarball.
 *
 * `baseUrl` is trusted input: today it is only ever the production default or a value
 * the caller explicitly passed (e.g. a test), never attacker/user-controlled at the CLI
 * level — treat exposing it as a user-facing flag (e.g. a custom update-server URL) as
 * reopening SSRF exposure that would need its own review.
 */
import { execFileSync } from 'child_process';
import { createHash, randomBytes } from 'crypto';
import { createReadStream, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { basename, dirname, join } from 'path';

import type { RemotePlatform } from './detect-remote-platform.js';
import { platformArchKey } from './platform-arch.js';
import { verifyManifestSignatureHybrid } from './release-signing.js';

const DEFAULT_HEADLESS_RELEASE_BASE_URL = 'https://notecove.io/updates/headless';

const DOWNLOAD_COMPLETE_SENTINEL = '.download-complete';
const NETWORK_TIMEOUT_MS = 30_000;

interface HeadlessReleaseManifestEntry {
  file: string;
  /** Informational only (shown in logs/tooling) — the download is validated by `sha256`, not this. */
  size: number;
  sha256: string;
}

export interface HeadlessReleaseManifest {
  version: string;
  releaseDate: string;
  /**
   * Keyed by `platformArchKey()` (e.g. `"linux-x64"`). This type mirrors the JSON
   * `upload-headless-release.sh` generates — keep the two in sync.
   */
  platforms: Record<string, HeadlessReleaseManifestEntry>;
}

/** Independent of any repo root — unlike `resolveLocalBuildDir`'s `headless-release/` dir, which lives inside a checkout. */
export function defaultHeadlessCacheDir(): string {
  return join(homedir(), '.notecove', 'headless-cache');
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '');
}

function isValidManifest(value: unknown): value is HeadlessReleaseManifest {
  if (!value || typeof value !== 'object') return false;
  const manifest = value as Record<string, unknown>;
  if (typeof manifest.version !== 'string' || typeof manifest.releaseDate !== 'string') {
    return false;
  }
  if (!manifest.platforms || typeof manifest.platforms !== 'object') return false;
  return Object.values(manifest.platforms as Record<string, unknown>).every((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const e = entry as Record<string, unknown>;
    return typeof e.file === 'string' && typeof e.size === 'number' && typeof e.sha256 === 'string';
  });
}

function sha256File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(path);
    stream.on('error', reject);
    stream.on('data', (chunk: Buffer) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * Throws if `tarballPath` contains any entry that would escape `destDir` on extraction
 * (an absolute path, or a `..` path segment) — defends against a maliciously crafted
 * tarball overwriting files outside the intended destination ("tar slip").
 */
function assertSafeTarEntries(tarballPath: string): void {
  // Bare archive name + cwd: GNU tar on Windows reads a 'C:\...' path as a remote host
  const listing = execFileSync('tar', ['-tzf', basename(tarballPath)], {
    cwd: dirname(tarballPath),
    encoding: 'utf-8',
    timeout: NETWORK_TIMEOUT_MS,
  });
  for (const rawLine of listing.split('\n')) {
    const entry = rawLine.trim();
    if (!entry) continue;
    if (entry.startsWith('/') || entry.split('/').includes('..')) {
      throw new Error(`Refusing to extract headless release: unsafe tar entry path "${entry}"`);
    }
  }
}

/**
 * @param cacheRoot Root cache directory — see `defaultHeadlessCacheDir`.
 * @param version Exact CLI version to resolve a release for (never a range).
 * @param target Platform/arch to resolve a release for.
 * @param baseUrl Update-server base URL; overridable (tests use a local fixture server).
 * @returns The extracted release directory, or `null` if no matching release is
 *   published — e.g. a dev build between releases, or a target the manifest doesn't
 *   (yet) list. Callers should treat `null` as "try another resolution strategy", not as
 *   an error.
 * @throws If the manifest can't be verified (missing/invalid signature), is malformed,
 *   or the downloaded tarball's checksum doesn't match the (now-trusted) manifest —
 *   these indicate tampering/corruption, not unavailability, and are never swallowed
 *   into a `null` return.
 */
export async function downloadHeadlessRelease(
  cacheRoot: string,
  version: string,
  target: RemotePlatform,
  baseUrl: string = DEFAULT_HEADLESS_RELEASE_BASE_URL
): Promise<string | null> {
  const normalizedBaseUrl = normalizeBaseUrl(baseUrl);
  const key = platformArchKey(target);
  const destDir = join(cacheRoot, version, key);
  if (existsSync(join(destDir, DOWNLOAD_COMPLETE_SENTINEL))) {
    return destDir;
  }

  let manifestBytes: Buffer;
  try {
    const res = await fetch(`${normalizedBaseUrl}/headless-latest.json`, {
      signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.error(`Headless release manifest fetch failed: HTTP ${res.status}`);
      return null;
    }
    manifestBytes = Buffer.from(await res.arrayBuffer());
  } catch (err) {
    console.error(
      `Headless release manifest fetch failed: ${err instanceof Error ? err.message : String(err)}`
    );
    return null;
  }

  let signatureBase64: string;
  try {
    const sigRes = await fetch(`${normalizedBaseUrl}/headless-latest.json.sig`, {
      signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS),
    });
    if (!sigRes.ok) {
      throw new Error(`manifest signature fetch failed: HTTP ${sigRes.status}`);
    }
    signatureBase64 = (await sigRes.text()).trim();
  } catch (err) {
    throw new Error(
      `Could not fetch the headless release manifest's signature (refusing to trust an ` +
        `unsigned manifest): ${err instanceof Error ? err.message : String(err)}`,
      { cause: err }
    );
  }

  // ML-DSA (post-quantum) sidecar signature — soft rollout: a 404 means the server hasn't
  // started publishing it yet, which is fine (ed25519 alone still verifies); any other
  // failure is NOT treated as "absent" and is fatal, since it could mean a server that
  // started publishing the sidecar is now failing to serve it correctly.
  let mlDsaSignatureBase64: string | undefined;
  try {
    const mlDsaSigRes = await fetch(`${normalizedBaseUrl}/headless-latest.json.sig.mldsa65`, {
      signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS),
    });
    if (mlDsaSigRes.status === 404) {
      console.warn(
        'Headless release server does not yet publish an ML-DSA (post-quantum) manifest ' +
          'signature — verifying with ed25519 only. Consider upgrading the update server.'
      );
      mlDsaSignatureBase64 = undefined;
    } else if (!mlDsaSigRes.ok) {
      throw new Error(`ml-dsa sidecar signature fetch failed: HTTP ${mlDsaSigRes.status}`);
    } else {
      mlDsaSignatureBase64 = (await mlDsaSigRes.text()).trim();
    }
  } catch (err) {
    throw new Error(
      `Could not fetch the headless release manifest's ml-dsa sidecar signature: ${
        err instanceof Error ? err.message : String(err)
      }`,
      { cause: err }
    );
  }

  if (!verifyManifestSignatureHybrid(manifestBytes, signatureBase64, mlDsaSignatureBase64)) {
    throw new Error(
      'Headless release manifest signature verification failed — refusing to trust its ' +
        'checksums. The manifest may be corrupted or tampered with.'
    );
  }

  let parsedManifest: unknown;
  try {
    parsedManifest = JSON.parse(manifestBytes.toString('utf-8'));
  } catch (err) {
    throw new Error(
      `Headless release manifest is not valid JSON despite a valid signature: ${
        err instanceof Error ? err.message : String(err)
      }`,
      { cause: err }
    );
  }
  if (!isValidManifest(parsedManifest)) {
    throw new Error('Headless release manifest has an unexpected shape despite a valid signature.');
  }
  const manifest = parsedManifest;

  if (manifest.version !== version) return null;
  const platformEntry = manifest.platforms[key];
  if (!platformEntry) return null;

  const workDir = join(
    cacheRoot,
    `.${version}-${key}-${process.pid}-${randomBytes(4).toString('hex')}`
  );
  const tarballPath = `${workDir}.tar.gz.download`;
  mkdirSync(workDir, { recursive: true });
  const tarballUrl = `${normalizedBaseUrl}/${platformEntry.file}`;

  try {
    execFileSync('curl', ['-fsSL', '-o', tarballPath, tarballUrl], {
      stdio: 'inherit',
      timeout: NETWORK_TIMEOUT_MS,
    });

    const actualSha256 = await sha256File(tarballPath);
    if (actualSha256 !== platformEntry.sha256) {
      throw new Error(
        `Downloaded headless release checksum mismatch for ${key}: expected ` +
          `${platformEntry.sha256}, got ${actualSha256}. Refusing to use it — the ` +
          `download may be corrupted or tampered with.`
      );
    }

    assertSafeTarEntries(tarballPath);
    execFileSync('tar', ['-xzf', basename(tarballPath), '-C', workDir.replace(/\\/g, '/')], {
      cwd: dirname(tarballPath),
      stdio: 'inherit',
      timeout: NETWORK_TIMEOUT_MS,
    });
    writeFileSync(join(workDir, DOWNLOAD_COMPLETE_SENTINEL), '');

    mkdirSync(join(cacheRoot, version), { recursive: true });
    rmSync(destDir, { recursive: true, force: true });
    renameSync(workDir, destDir);
  } catch (err) {
    rmSync(workDir, { recursive: true, force: true });
    throw err;
  } finally {
    rmSync(tarballPath, { force: true });
  }

  return destDir;
}
