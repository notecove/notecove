/**
 * Plaintext scan of an encrypted storage directory.
 *
 * Everything in an encrypted SD must be NCE1 except the plaintext allowlist (`SD_ID`,
 * `SD_VERSION`, `MIGRATED_TO`, `keys/KEYINFO`, `keys/*.slot`). The scan reads raw on-disk bytes
 * through an injected read-only disk (never a decrypting adapter, so it sees what a thief of the
 * directory would) and needs no key: for each NCE1 file it checks the header and then walks the
 * frame chain using the plaintext length fields, so bytes appended after a valid header or frame
 * are caught. Only headers and 4-byte length fields are read from encrypted files.
 *
 * Empty files and `.DS_Store` are ignored. A final incomplete frame (crash mid-append) is
 * tolerated and reported in `tornTails`, as is a file holding only the start of a valid header.
 * This module must stay free of Node imports; paths are '/'-separated and relative to the SD
 * root, with '' as the root.
 */

import {
  FRAME_OVERHEAD_BYTES,
  HEADER_BYTES,
  MAX_FRAME_PLAINTEXT_BYTES,
  NCE1_MAGIC,
  NCE1_VERSION,
} from './nce1.js';

export type SdScanEntryKind = 'file' | 'directory' | 'other';

export interface SdScanDisk {
  /** Entries of a directory; symlinks and other non-regular entries are kind 'other' */
  list(dir: string): Promise<{ name: string; kind: SdScanEntryKind }[]>;
  size(path: string): Promise<number>;
  /** May return fewer bytes than asked at end of file */
  readRange(path: string, offset: number, length: number): Promise<Uint8Array>;
}

export type PlaintextViolationReason =
  | 'not-encrypted'
  | 'bad-header'
  | 'bad-frames'
  | 'known-plaintext'
  | 'known-plaintext-in-name'
  | 'sd-not-encrypted';

export interface PlaintextViolation {
  /** Path relative to the SD root, '/'-separated */
  path: string;
  reason: PlaintextViolationReason;
  detail?: string;
}

export interface ScanOptions {
  /** Strings that must not appear in any name, allowlisted file, or non-NCE1 file. Default: none */
  knownPlaintext?: string[];
  /** Whether SD_VERSION must be 2 and keys/KEYINFO must exist. Default true */
  expectEncrypted?: boolean;
}

export interface ScanResult {
  ok: boolean;
  violations: PlaintextViolation[];
  encryptedFiles: number;
  allowlistedFiles: number;
  /** Encrypted files that end early, in a frame or in the header (tolerated: may still be arriving) */
  tornTails: string[];
}

const ALLOWLIST_ROOT_FILES = new Set(['SD_ID', 'SD_VERSION', 'MIGRATED_TO']);
const LITTER = new Set(['.DS_Store']);
const SD_VERSION_FILE = 'SD_VERSION';
const KEYINFO_FILE = 'keys/KEYINFO';
const LENGTH_FIELD_BYTES = 4;

function isAllowlisted(rel: string): boolean {
  if (ALLOWLIST_ROOT_FILES.has(rel) || rel === KEYINFO_FILE) return true;
  return /^keys\/[^/]+\.slot$/.test(rel);
}

type FileClass = 'ok' | 'not-nce1' | 'bad-header';

function classifyHeader(head: Uint8Array): FileClass {
  const magicMatches = NCE1_MAGIC.every((b, i) => head[i] === b);
  if (!magicMatches) return 'not-nce1';
  return head.length < HEADER_BYTES || head[4] !== NCE1_VERSION ? 'bad-header' : 'ok';
}

/** The bytes are the start of a valid header: the magic and version, as far as they go */
function isHeaderPrefix(head: Uint8Array): boolean {
  const expected = [...NCE1_MAGIC, NCE1_VERSION];
  return head.every((b, i) => i >= expected.length || b === expected[i]);
}

/** Walks frame length fields; returns whether the chain is well formed and whether it ends torn */
async function walkFrames(
  disk: SdScanDisk,
  path: string,
  size: number
): Promise<{ valid: boolean; torn: boolean }> {
  let offset = HEADER_BYTES;
  while (offset < size) {
    if (size - offset < LENGTH_FIELD_BYTES) return { valid: true, torn: true };
    const lenBytes = await disk.readRange(path, offset, LENGTH_FIELD_BYTES);
    if (lenBytes.length < LENGTH_FIELD_BYTES) return { valid: true, torn: true };
    const len = new DataView(lenBytes.buffer, lenBytes.byteOffset, LENGTH_FIELD_BYTES).getUint32(
      0,
      true
    );
    if (len > MAX_FRAME_PLAINTEXT_BYTES) return { valid: false, torn: false };
    const frameBytes = len + FRAME_OVERHEAD_BYTES;
    if (offset + frameBytes > size) return { valid: true, torn: true };
    offset += frameBytes;
  }
  return { valid: true, torn: false };
}

function containsAny(haystack: Uint8Array, needles: string[]): string | undefined {
  const text = new TextDecoder('utf-8', { fatal: false }).decode(haystack);
  return needles.find((n) => n.length > 0 && text.includes(n));
}

export async function scanSdForPlaintext(
  disk: SdScanDisk,
  options: ScanOptions = {}
): Promise<ScanResult> {
  const known = options.knownPlaintext ?? [];
  const expectEncrypted = options.expectEncrypted ?? true;
  const violations: PlaintextViolation[] = [];
  const tornTails: string[] = [];
  const seen = new Set<string>();
  let encryptedFiles = 0;
  let allowlistedFiles = 0;

  const scanAllowlisted = async (rel: string, size: number): Promise<void> => {
    allowlistedFiles++;
    const bytes = await disk.readRange(rel, 0, size);
    const leaked = containsAny(bytes, known);
    if (leaked !== undefined)
      violations.push({ path: rel, reason: 'known-plaintext', detail: leaked });
    if (rel === SD_VERSION_FILE && expectEncrypted) {
      const version = new TextDecoder().decode(bytes).trim();
      if (version !== '2') {
        violations.push({
          path: rel,
          reason: 'sd-not-encrypted',
          detail: `SD_VERSION is "${version}", expected 2`,
        });
      }
    }
  };

  const scanOther = async (rel: string, size: number): Promise<void> => {
    const head = await disk.readRange(rel, 0, Math.min(size, HEADER_BYTES));
    const kind = classifyHeader(head);
    if (head.length < HEADER_BYTES && isHeaderPrefix(head)) {
      // The rest of the file has not arrived yet (or the write was cut short): nothing readable
      encryptedFiles++;
      tornTails.push(rel);
    } else if (kind === 'bad-header') {
      violations.push({ path: rel, reason: 'bad-header' });
    } else if (kind === 'ok') {
      const frames = await walkFrames(disk, rel, size);
      if (!frames.valid) {
        violations.push({
          path: rel,
          reason: 'bad-frames',
          detail: 'bytes after the header are not a valid NCE1 frame chain',
        });
        return;
      }
      encryptedFiles++;
      if (frames.torn) tornTails.push(rel);
    } else {
      const leaked =
        known.length > 0 ? containsAny(await disk.readRange(rel, 0, size), known) : undefined;
      violations.push({
        path: rel,
        reason: leaked !== undefined ? 'known-plaintext' : 'not-encrypted',
        ...(leaked !== undefined ? { detail: leaked } : {}),
      });
    }
  };

  const walk = async (dir: string): Promise<void> => {
    const entries = (await disk.list(dir)).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (LITTER.has(entry.name)) continue;
      const rel = dir === '' ? entry.name : `${dir}/${entry.name}`;
      seen.add(rel);

      const leakedName = known.find((n) => n.length > 0 && entry.name.includes(n));
      if (leakedName !== undefined) {
        violations.push({ path: rel, reason: 'known-plaintext-in-name', detail: leakedName });
      }

      if (entry.kind === 'directory') {
        await walk(rel);
      } else if (entry.kind === 'other') {
        violations.push({ path: rel, reason: 'not-encrypted', detail: 'unexpected entry type' });
      } else {
        const size = await disk.size(rel);
        if (isAllowlisted(rel)) await scanAllowlisted(rel, size);
        else if (size > 0) await scanOther(rel, size);
      }
    }
  };

  await walk('');

  if (expectEncrypted) {
    for (const required of [SD_VERSION_FILE, KEYINFO_FILE]) {
      if (!seen.has(required)) {
        violations.push({ path: required, reason: 'sd-not-encrypted', detail: 'missing' });
      }
    }
  }

  return { ok: violations.length === 0, violations, encryptedFiles, allowlistedFiles, tornTails };
}

/** Throws with a readable report when the SD holds plaintext outside the allowlist. */
export async function assertNoPlaintext(
  disk: SdScanDisk,
  options: ScanOptions = {},
  label = 'storage directory'
): Promise<void> {
  const result = await scanSdForPlaintext(disk, options);
  if (result.ok) return;
  const lines = result.violations.map(
    (v) => `  ${v.path}: ${v.reason}${v.detail !== undefined ? ` (${v.detail})` : ''}`
  );
  throw new Error(`Plaintext found in encrypted ${label}:\n${lines.join('\n')}`);
}
