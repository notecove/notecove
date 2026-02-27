#!/usr/bin/env node

/**
 * Entity Sync Test Coverage Check
 *
 * Validates that every syncable entity type in the entity registry has
 * corresponding E2E sync test files. Run as part of CI to catch missing
 * test coverage when new entity types are added.
 *
 * Usage:
 *   node tools/check-entity-sync-coverage.js
 *
 * Requires: `pnpm build` must have been run first (reads built shared package).
 *
 * @see ADR/testing/sync-test-guardrails.md
 * @see packages/shared/src/types/entity-registry.ts
 */

import { existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(__dirname, '..');
const e2eDir = resolve(projectRoot, 'packages/desktop/e2e');

async function main() {
  // Import the built entity registry
  let SYNCABLE_ENTITY_TYPES;
  try {
    const registry = await import(
      resolve(projectRoot, 'packages/shared/dist/esm/types/entity-registry.js')
    );
    SYNCABLE_ENTITY_TYPES = registry.SYNCABLE_ENTITY_TYPES;
  } catch (e) {
    console.error('Failed to import entity registry. Run "pnpm build" first.');
    console.error(e.message);
    process.exit(1);
  }

  const missing = [];

  for (const entity of SYNCABLE_ENTITY_TYPES) {
    for (const testFile of entity.expectedSyncTestFiles) {
      const fullPath = resolve(e2eDir, testFile);
      if (!existsSync(fullPath)) {
        missing.push({
          entityType: entity.type,
          label: entity.label,
          file: testFile,
          fullPath,
        });
      }
    }
  }

  if (missing.length > 0) {
    console.error('\nEntity Sync Test Coverage Check FAILED\n');
    console.error('The following entity types are missing expected sync test files:\n');
    for (const m of missing) {
      console.error(`  ${m.label} (${m.entityType}):`);
      console.error(`    Missing: packages/desktop/e2e/${m.file}`);
    }
    console.error('\nSee ADR/testing/sync-test-guardrails.md for the checklist.');
    console.error('Add the entity type to packages/shared/src/types/entity-registry.ts');
    console.error('and create the required test files.\n');
    process.exit(1);
  }

  console.log(
    `Entity sync coverage OK: ${SYNCABLE_ENTITY_TYPES.length} entity types, all test files present.`
  );
}

main();
