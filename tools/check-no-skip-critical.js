#!/usr/bin/env node

/**
 * Critical Test Skip Detection
 *
 * Scans protected test directories and files for skip patterns and fails if
 * any are found. Zero-tolerance policy: no test in a protected path may be
 * skipped without removing it from the protected scope first.
 *
 * Jest patterns detected:  it.skip, test.skip, describe.skip, xit, xtest, xdescribe
 * XCTest patterns detected: XCTSkip, XCTSkipIf, XCTSkipUnless
 *
 * Usage:
 *   node tools/check-no-skip-critical.js [--root <projectRoot>]
 *
 * @see ADR/testing/critical-test-protection.md
 */

import { readFileSync, existsSync, readdirSync, statSync } from 'fs';
import { resolve, dirname, join, relative } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

const args = process.argv.slice(2);
const rootFlagIdx = args.indexOf('--root');
const projectRoot = rootFlagIdx !== -1 ? resolve(args[rootFlagIdx + 1]) : resolve(__dirname, '..');

// ── Protected scope ───────────────────────────────────────────────────────────
// Directories and files that must never contain skip patterns.
// Paths are relative to project root.
//
// Scope is intentionally limited to pure invariant/unit tests where zero skips
// are acceptable. E2E specs and some iOS files may have legitimate documented
// skips (known bugs, conditional XCTSkip) — those files are protected by the
// catalog checker (check-critical-tests.js) instead.

const PROTECTED_PATHS = [
  // All property-based tests — mathematical invariants, zero-tolerance
  'packages/shared/src/storage/__tests__/property-based',
  // Core sync unit tests — protocol invariants, zero-tolerance
  'packages/shared/src/storage/__tests__/activity-sync.test.ts',
  'packages/shared/src/storage/__tests__/deletion-sync.test.ts',
  'packages/shared/src/storage/__tests__/activity-logger.test.ts',
  'packages/shared/src/storage/__tests__/binary-format.test.ts',
  'packages/shared/src/storage/__tests__/activity-sync-persistent.test.ts',
  'packages/shared/src/storage/__tests__/crash-recovery.test.ts',
  // E2E specs without known-bug skips
  'packages/desktop/e2e/cross-machine-sync-smoke.spec.ts',
  'packages/desktop/e2e/cross-machine-sync-creation.spec.ts',
  'packages/desktop/e2e/cross-machine-sync-updates.spec.ts',
  'packages/desktop/e2e/cross-machine-sync-deletion-sloppy.spec.ts',
  'packages/desktop/e2e/cross-machine-sync-comments.spec.ts',
  'packages/desktop/e2e/cross-machine-sync-file-simulator.spec.ts',
  'packages/desktop/e2e/cross-machine-sync-instances.spec.ts',
  'packages/desktop/e2e/cross-machine-sync-note-move.spec.ts',
  'packages/desktop/e2e/cross-machine-sync-move-conflict.spec.ts',
  // Encryption at rest: crypto layer unit tests and encrypted-SD e2e scenarios, zero-tolerance
  'packages/shared/src/crypto/__tests__/nce1.test.ts',
  'packages/shared/src/crypto/__tests__/encrypting-fs-adapter.test.ts',
  'packages/shared/src/crypto/__tests__/sd-key-material.test.ts',
  'packages/shared/src/crypto/__tests__/sd-transcoder.test.ts',
  'packages/shared/src/crypto/__tests__/sd-plaintext-scan.test.ts',
  'packages/shared/src/crypto/__tests__/sd-freeze.test.ts',
  'packages/shared/src/crypto/__tests__/encrypted-storage-suites.test.ts',
  'packages/shared/src/crypto/__tests__/node-crypto-provider.test.ts',
  'packages/desktop/e2e/encrypted-sd-sync.spec.ts',
  'packages/desktop/e2e/encrypted-sd-conversion.spec.ts',
  'packages/desktop/e2e/encrypted-sd-lifecycle.spec.ts',
  'packages/desktop/e2e/ios-encrypted-sd-sync.spec.ts',
  'packages/ios/NoteCoveTests/Crypto/SDFileGatewayTests.swift',
  'packages/ios/NoteCoveTests/Storage/EncryptedSDCRDTTests.swift',
  'packages/ios/NoteCoveTests/Storage/EncryptedSDSloppySyncTests.swift',
  // iOS XCTest files without conditional XCTSkip
  // note-sync.spec.ts, task-sync.spec.ts: have known-bug test.skip (cross-instance restore bug)
  // ProjectCRDTTests.swift: has conditional XCTSkip in test bodies
  // All of the above are still protected by check-critical-tests.js
  'packages/ios/NoteCoveTests/SequenceVerificationTests.swift',
  'packages/ios/NoteCoveTests/CustomStateSyncTests.swift',
  'packages/ios/NoteCoveTests/FeatureParityIntegrationTests.swift',
  'packages/ios/NoteCoveTests/SmartFolderCRDTTests.swift',
  'packages/ios/NoteCoveTests/SDWriteRoutingTests.swift',
];

// ── Skip patterns ─────────────────────────────────────────────────────────────

/** @type {Array<{ pattern: RegExp, label: string }>} */
const JEST_SKIP_PATTERNS = [
  { pattern: /\bit\.skip\s*\(/, label: 'it.skip(' },
  { pattern: /\btest\.skip\s*\(/, label: 'test.skip(' },
  { pattern: /\bdescribe\.skip\s*\(/, label: 'describe.skip(' },
  { pattern: /\bxit\s*\(/, label: 'xit(' },
  { pattern: /\bxtest\s*\(/, label: 'xtest(' },
  { pattern: /\bxdescribe\s*\(/, label: 'xdescribe(' },
];

/** @type {Array<{ pattern: RegExp, label: string }>} */
const XCTEST_SKIP_PATTERNS = [
  { pattern: /\bXCTSkip\s*\(/, label: 'XCTSkip(' },
  { pattern: /\bXCTSkipIf\s*\(/, label: 'XCTSkipIf(' },
  { pattern: /\bXCTSkipUnless\s*\(/, label: 'XCTSkipUnless(' },
];

function isSwiftFile(filePath) {
  return filePath.endsWith('.swift');
}

function getPatternsForFile(filePath) {
  return isSwiftFile(filePath) ? XCTEST_SKIP_PATTERNS : JEST_SKIP_PATTERNS;
}

// ── File collection ───────────────────────────────────────────────────────────

function collectFiles(absPath) {
  if (!existsSync(absPath)) return [];
  const stat = statSync(absPath);
  if (stat.isFile()) return [absPath];
  if (!stat.isDirectory()) return [];

  const result = [];
  for (const entry of readdirSync(absPath)) {
    result.push(...collectFiles(join(absPath, entry)));
  }
  return result;
}

// ── Main ──────────────────────────────────────────────────────────────────────

function main() {
  const violations = [];

  for (const relPath of PROTECTED_PATHS) {
    const absPath = resolve(projectRoot, relPath);
    const files = collectFiles(absPath);

    for (const filePath of files) {
      const source = readFileSync(filePath, 'utf8');
      const lines = source.split('\n');
      const patterns = getPatternsForFile(filePath);
      const relFilePath = relative(projectRoot, filePath);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        for (const { pattern, label } of patterns) {
          if (pattern.test(line)) {
            violations.push({ file: relFilePath, line: i + 1, label, content: line.trim() });
          }
        }
      }
    }
  }

  if (violations.length > 0) {
    console.error(`\nCritical Test Skip Detection FAILED\n`);
    console.error(`${violations.length} skip pattern(s) found in protected test files:\n`);
    for (const v of violations) {
      console.error(`  ${v.file}:${v.line}`);
      console.error(`    Pattern: ${v.label}`);
      console.error(`    Content: ${v.content}\n`);
    }
    console.error(`Protected tests must not be skipped. To legitimately skip a test, remove it`);
    console.error(`from the protected scope in tools/check-no-skip-critical.js and from the`);
    console.error(`catalog in tools/critical-test-catalog.json.\n`);
    console.error(`See ADR/testing/critical-test-protection.md for the pattern.`);
    process.exit(1);
  }

  const totalFiles = PROTECTED_PATHS.reduce(
    (sum, p) => sum + collectFiles(resolve(projectRoot, p)).length,
    0
  );
  console.log(
    `Critical test skip detection OK: ${totalFiles} file(s) scanned, no skip patterns found.`
  );
}

main();
