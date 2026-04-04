#!/usr/bin/env node

/**
 * CLI Endpoint Sync Coverage Check
 *
 * Validates that every mutating CLI endpoint in the registry has a
 * corresponding cross-machine E2E sync test file. Run as part of CI to
 * catch missing test coverage when new mutating endpoints are added.
 *
 * Usage:
 *   node tools/check-cli-endpoint-sync-coverage.js
 *
 * No build step required: reads cli-endpoint-registry.json directly.
 *
 * @see ADR/testing/cli-endpoint-sync-coverage.md
 * @see packages/desktop/src/main/cli-server/cli-endpoint-registry.json
 */

import { existsSync, readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(__dirname, '..');
const e2eDir = resolve(projectRoot, 'packages/desktop/e2e');
const registryPath = resolve(
  projectRoot,
  'packages/desktop/src/main/cli-server/cli-endpoint-registry.json'
);

// Read registry directly from JSON — no build step needed
const CLI_MUTATING_ENDPOINTS = JSON.parse(readFileSync(registryPath, 'utf-8'));

const missing = [];

for (const entry of CLI_MUTATING_ENDPOINTS) {
  const fullPath = resolve(e2eDir, entry.crossMachineTestFile);
  if (!existsSync(fullPath)) {
    missing.push({
      endpoint: `${entry.method} ${entry.path}`,
      description: entry.description,
      file: entry.crossMachineTestFile,
      fullPath,
    });
  }
}

if (missing.length > 0) {
  console.error('\nCLI Endpoint Sync Coverage Check FAILED\n');
  console.error('The following mutating CLI endpoints are missing cross-machine E2E sync tests:\n');
  for (const m of missing) {
    console.error(`  ${m.endpoint} — ${m.description}`);
    console.error(`    Missing: packages/desktop/e2e/${m.file}`);
  }
  console.error('\nSee ADR/testing/cli-endpoint-sync-coverage.md for requirements.');
  console.error(
    'Add the endpoint to cli-endpoint-registry.json and create the required test file.\n'
  );
  process.exit(1);
}

console.log(
  `CLI endpoint sync coverage OK: ${CLI_MUTATING_ENDPOINTS.length} mutating endpoints, all cross-machine test files present.`
);
