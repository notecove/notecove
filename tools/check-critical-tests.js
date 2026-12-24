#!/usr/bin/env node

/**
 * Critical Test Catalog Check
 *
 * Verifies that every test listed in tools/critical-test-catalog.json exists
 * in its source file and is not skipped. CI fails if any protected test is
 * missing, deleted, or .skip'd.
 *
 * Rename tolerance is intentional: if a protected test description is renamed,
 * this script fails, forcing an explicit catalog update (code-review surface).
 *
 * Usage:
 *   node tools/check-critical-tests.js [--root <projectRoot>]
 *
 * @see ADR/testing/critical-test-protection.md
 * @see tools/critical-test-catalog.json
 */

import { readFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

const args = process.argv.slice(2);
const rootFlagIdx = args.indexOf('--root');
const projectRoot = rootFlagIdx !== -1 ? resolve(args[rootFlagIdx + 1]) : resolve(__dirname, '..');

const catalogPath = resolve(projectRoot, 'tools', 'critical-test-catalog.json');

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Returns true if the line is the active (non-skipped) form of an `it`/`test`
 * call with the given description.
 *
 * Accepts:
 *   it('desc', ...)
 *   it("desc", ...)
 *   test('desc', ...)
 *   test("desc", ...)
 *
 * Rejects (skipped forms):
 *   it.skip('desc', ...)
 *   test.skip('desc', ...)
 *   xit('desc', ...)
 *   xtest('desc', ...)
 */
function matchesActiveJestTest(line, description) {
  const escaped = description.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Match active it() or test() — must NOT have a leading x or .skip
  const active = new RegExp(`(?<![.x])\\b(?:it|test)\\s*\\(\\s*['"]${escaped}['"]`);
  return active.test(line);
}

/**
 * Returns true if the line is a skipped form of a test with the given description.
 *
 * Detects:
 *   it.skip('desc', ...)
 *   test.skip('desc', ...)
 *   xit('desc', ...)
 *   xtest('desc', ...)
 */
function matchesSkippedJestTest(line, description) {
  const escaped = description.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const skipped = new RegExp(`(?:it\\.skip|test\\.skip|xit|xtest)\\s*\\(\\s*['"]${escaped}['"]`);
  return skipped.test(line);
}

/**
 * Returns true if the line declares an XCTest function with the given name.
 * Handles optional `async`, `throws`, `async throws` modifiers.
 */
function matchesXCTestFunction(line, funcName) {
  const escaped = funcName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\bfunc\\s+${escaped}\\s*\\(`).test(line);
}

// ── Main ──────────────────────────────────────────────────────────────────────

function main() {
  if (!existsSync(catalogPath)) {
    console.error(`Critical Test Catalog Check FAILED`);
    console.error(`  Catalog not found: ${catalogPath}`);
    process.exit(1);
  }

  let catalog;
  try {
    catalog = JSON.parse(readFileSync(catalogPath, 'utf8'));
  } catch (e) {
    console.error(`Critical Test Catalog Check FAILED`);
    console.error(`  Failed to parse catalog: ${e.message}`);
    process.exit(1);
  }

  const { entries = [], minimumEntries = 50 } = catalog;

  // Count total protected tests
  const totalTests = entries.reduce((sum, entry) => sum + (entry.tests?.length ?? 0), 0);
  if (totalTests < minimumEntries) {
    console.error(`Critical Test Catalog Check FAILED`);
    console.error(
      `  Catalog has ${totalTests} protected test(s) but minimum is ${minimumEntries}.`
    );
    console.error(`  The catalog must not be emptied to bypass enforcement.`);
    process.exit(1);
  }

  const violations = [];

  for (const entry of entries) {
    const { file, type, tests = [] } = entry;
    const filePath = resolve(projectRoot, file);

    if (!existsSync(filePath)) {
      violations.push({ file, reason: 'File not found', test: null });
      continue;
    }

    const source = readFileSync(filePath, 'utf8');
    const lines = source.split('\n');

    if (type === 'jest') {
      for (const description of tests) {
        let found = false;
        let skipped = false;

        for (const line of lines) {
          if (matchesSkippedJestTest(line, description)) {
            skipped = true;
            break;
          }
          if (matchesActiveJestTest(line, description)) {
            found = true;
          }
        }

        if (skipped) {
          violations.push({
            file,
            test: description,
            reason: 'Test is skipped (.skip / x-prefix)',
          });
        } else if (!found) {
          violations.push({
            file,
            test: description,
            reason: 'Test description not found in file',
          });
        }
      }
    } else if (type === 'xctest') {
      for (const funcName of tests) {
        const found = lines.some((line) => matchesXCTestFunction(line, funcName));
        if (!found) {
          violations.push({ file, test: funcName, reason: 'XCTest function not found in file' });
        }
      }
    } else {
      violations.push({ file, test: null, reason: `Unknown entry type: ${type}` });
    }
  }

  if (violations.length > 0) {
    console.error(`\nCritical Test Catalog Check FAILED\n`);
    console.error(`${violations.length} protected test(s) are missing or skipped:\n`);
    for (const v of violations) {
      if (v.test) {
        console.error(`  ${v.file}`);
        console.error(`    ${v.reason}: "${v.test}"\n`);
      } else {
        console.error(`  ${v.file}: ${v.reason}\n`);
      }
    }
    console.error(`See tools/critical-test-catalog.json to review protected tests.`);
    console.error(
      `If a test was intentionally renamed, update the catalog to match the new description.`
    );
    console.error(`See ADR/testing/critical-test-protection.md for the pattern.\n`);
    process.exit(1);
  }

  console.log(
    `Critical test catalog OK: ${entries.length} file(s), ${totalTests} protected test(s) all present and active.`
  );
}

main();
