#!/usr/bin/env node

if (process.env['nc_canary'] === '1') {
  console.error('ERROR: agents are not allowed to run ci-local-slow-as-fuck');
  process.exit(1);
}

/**
 * Local CI script - runs all checks that would run in CI
 * Run this before merging to main to ensure everything passes
 *
 * Usage:
 *   pnpm ci-local             # Full CI with coverage (for pre-commit)
 *   pnpm ci-local --fast      # Skip coverage (for rapid iteration)
 *   pnpm ci-local --skip-ios  # Skip iOS build and data flow lint (e.g. during release)
 */

import { execSync } from 'child_process';
import { exit } from 'process';

const fastMode = process.argv.includes('--fast');
const skipIos = process.argv.includes('--skip-ios');

const checks = [
  {
    name: 'Cleanup',
    cmd: 'find . -name "*.log" -type f -not -path "./packages/ios/fixtures/*" -delete && rm -rf packages/*/coverage packages/*/.nyc_output',
  },
  { name: 'Format Check', cmd: 'pnpm format' },
  { name: 'Lint', cmd: 'pnpm lint' },
  { name: 'Dead Code Check', cmd: 'pnpm knip' },
  { name: 'ADR Rules Lint', cmd: 'node tools/lint-adr-rules.js' },
  { name: 'Type Check', cmd: 'pnpm typecheck' },
  { name: 'Build', cmd: 'pnpm build' },
  {
    name: 'Entity Sync Coverage',
    cmd: 'node tools/check-entity-sync-coverage.js',
  },
  {
    name: 'CLI Endpoint Sync Coverage',
    cmd: 'node tools/check-cli-endpoint-sync-coverage.js',
  },
  {
    name: 'Critical Test Catalog',
    cmd: 'node tools/check-critical-tests.js',
  },
  {
    name: 'Critical Test Skip Detection',
    cmd: 'node tools/check-no-skip-critical.js',
  },
  {
    name: 'Rebuild for Node.js',
    cmd: 'cd packages/desktop && pnpm rebuild better-sqlite3',
  },
  { name: 'Unit Tests', cmd: 'pnpm test' },
  ...(skipIos
    ? []
    : [
        {
          name: 'iOS Build',
          cmd: "cd packages/ios && xcodebuild build -project NoteCove.xcodeproj -scheme NoteCove -destination 'platform=iOS Simulator,name=iPhone 17,OS=27.0' -quiet",
        },
        {
          name: 'iOS Data Flow Lint',
          cmd: 'bash tools/lint-ios-data-flow.sh',
        },
      ]),
  ...(fastMode ? [] : [{ name: 'Coverage', cmd: 'pnpm test:coverage' }]),
  {
    name: 'Rebuild for Electron',
    cmd: 'cd packages/desktop && npx @electron/rebuild -f -w better-sqlite3',
  },
  { name: 'E2E Tests', cmd: 'CI=true pnpm test:e2e' },
];

const modeLabel = fastMode
  ? 'FAST MODE - skipping coverage'
  : skipIos
    ? 'RELEASE MODE - skipping iOS'
    : 'FULL MODE - with coverage';
console.log(`🚀 Running local CI checks (${modeLabel})...\n`);

let failed = false;

for (const check of checks) {
  console.log(`\n📋 ${check.name}...`);
  console.log(`   $ ${check.cmd}\n`);

  try {
    execSync(check.cmd, { stdio: 'inherit', cwd: process.cwd() });
    console.log(`✅ ${check.name} passed\n`);
  } catch (error) {
    console.error(`❌ ${check.name} failed\n`);
    failed = true;
    break; // Stop on first failure
  }
}

if (failed) {
  console.error('\n❌ Local CI failed. Please fix the errors before committing.\n');
  exit(1);
} else {
  console.log('\n✅ All local CI checks passed! Safe to merge to main.\n');
  exit(0);
}
