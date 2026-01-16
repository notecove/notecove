/**
 * Comprehensive Migration Verification
 *
 * End-to-end verification of the entire migration process.
 * Runs all individual verification functions and generates a comprehensive report.
 *
 * This is the final validation step that ensures:
 * - All Base64 IDs converted to Base32
 * - All notes in sharded structure
 * - All folder references updated
 * - All media files migrated
 * - All content references updated
 */

import type { IdMigrationMap } from './types';
import { verifyNoteRenames } from './rename-notes';
import { verifyFolderTreeMigration } from './update-folder-tree';
import { verifyNoteMetadataMigration } from './update-note-metadata';
import { verifyBase32Migration, generateMigrationReport } from './verify-base32-migration';
import { verifyNoteSharding } from './shard-notes';
import { verifyMediaHashMapping } from './map-media-hash';
import { verifyMediaFileMove } from './move-media-files';
import { verifyContentReferences } from './update-content-references';

/**
 * Comprehensive verification result
 */
export interface ComprehensiveVerificationResult {
  /** Overall validity */
  valid: boolean;
  /** Aggregated errors from all verifications */
  errors: string[];
  /** Aggregated warnings from all verifications */
  warnings: string[];
  /** Individual verification results */
  details: {
    noteRenames: { valid: boolean; errors: string[]; warnings: string[] };
    folderTree: { valid: boolean; errors: string[]; warnings: string[] };
    noteMetadata: { valid: boolean; errors: string[]; warnings: string[] };
    base32Migration: { valid: boolean; errors: string[]; warnings: string[] };
    noteSharding: { valid: boolean; errors: string[]; warnings: string[] };
    mediaHashMapping: { valid: boolean; errors: string[]; warnings: string[] };
    mediaFileMove: { valid: boolean; errors: string[]; warnings: string[] };
    contentReferences: { valid: boolean; errors: string[]; warnings: string[] };
  };
}

/**
 * Run comprehensive migration verification
 *
 * Calls all individual verification functions and aggregates results.
 */
export async function runComprehensiveMigrationVerification(
  sdPath: string,
  idMap: IdMigrationMap,
  profileId: string | null
): Promise<ComprehensiveVerificationResult> {
  const errors: string[] = [];
  const warnings: string[] = [];

  // 1. Verify note renames (Base64 → Base32)
  const noteRenames = await verifyNoteRenames(sdPath, idMap);
  if (!noteRenames.valid) {
    errors.push('Note rename verification failed');
    errors.push(...noteRenames.errors.map((e) => `  - ${e}`));
  }
  warnings.push(...noteRenames.warnings.map((w) => `  - ${w}`));

  // 2. Verify folder tree CRDT (Base32 IDs)
  const folderTree = await verifyFolderTreeMigration(sdPath, idMap, profileId);
  if (!folderTree.valid) {
    errors.push('Folder tree verification failed');
    errors.push(...folderTree.errors.map((e) => `  - ${e}`));
  }
  warnings.push(...folderTree.warnings.map((w) => `  - ${w}`));

  // 3. Verify note metadata (Base32 folder references)
  const noteMetadata = await verifyNoteMetadataMigration(sdPath, idMap, profileId);
  if (!noteMetadata.valid) {
    errors.push('Note metadata verification failed');
    errors.push(...noteMetadata.errors.map((e) => `  - ${e}`));
  }
  warnings.push(...noteMetadata.warnings.map((w) => `  - ${w}`));

  // 4. Verify Base32 migration (comprehensive ID check)
  const base32Migration = await verifyBase32Migration(sdPath, idMap, profileId);
  if (!base32Migration.valid) {
    errors.push('Base32 ID migration verification failed');
    errors.push(...base32Migration.errors.map((e) => `  - ${e}`));
  }
  warnings.push(...base32Migration.warnings.map((w) => `  - ${w}`));

  // 5. Verify note sharding (flat → sharded structure)
  const noteSharding = await verifyNoteSharding(sdPath, idMap);
  if (!noteSharding.valid) {
    errors.push('Note sharding verification failed');
    errors.push(...noteSharding.errors.map((e) => `  - ${e}`));
  }
  warnings.push(...noteSharding.warnings.map((w) => `  - ${w}`));

  // 6. Verify media hash mapping
  const mediaHashMapping = await verifyMediaHashMapping(sdPath, idMap);
  if (!mediaHashMapping.valid) {
    errors.push('Media hash mapping verification failed');
    errors.push(...mediaHashMapping.errors.map((e) => `  - ${e}`));
  }
  warnings.push(...mediaHashMapping.warnings.map((w) => `  - ${w}`));

  // 7. Verify media file move
  const mediaFileMove = await verifyMediaFileMove(sdPath);
  if (!mediaFileMove.valid) {
    errors.push('Media file move verification failed');
    errors.push(...mediaFileMove.errors.map((e) => `  - ${e}`));
  }
  warnings.push(...mediaFileMove.warnings.map((w) => `  - ${w}`));

  // 8. Verify content references
  const contentReferences = await verifyContentReferences(sdPath, idMap);
  if (!contentReferences.valid) {
    errors.push('Content reference verification failed');
    errors.push(...contentReferences.errors.map((e) => `  - ${e}`));
  }
  warnings.push(...contentReferences.warnings.map((w) => `  - ${w}`));

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    details: {
      noteRenames,
      folderTree,
      noteMetadata,
      base32Migration,
      noteSharding,
      mediaHashMapping,
      mediaFileMove,
      contentReferences,
    },
  };
}

/**
 * Generate comprehensive verification report
 *
 * Creates a human-readable report from verification results.
 */
export function generateComprehensiveVerificationReport(
  result: ComprehensiveVerificationResult,
  idMap: IdMigrationMap
): string {
  const lines: string[] = [];

  lines.push('═══════════════════════════════════════════════════════════');
  lines.push('           COMPREHENSIVE MIGRATION VERIFICATION            ');
  lines.push('═══════════════════════════════════════════════════════════');
  lines.push('');

  // Overall status
  if (result.valid) {
    lines.push('✓ OVERALL STATUS: PASSED');
  } else {
    lines.push('✗ OVERALL STATUS: FAILED');
  }
  lines.push('');

  // Summary
  lines.push('───────────────────────────────────────────────────────────');
  lines.push('VERIFICATION SUMMARY');
  lines.push('───────────────────────────────────────────────────────────');
  lines.push('');

  const verifications = [
    { name: 'Note Renames (Base64 → Base32)', result: result.details.noteRenames },
    { name: 'Folder Tree (Base32 IDs)', result: result.details.folderTree },
    { name: 'Note Metadata (Base32 Refs)', result: result.details.noteMetadata },
    { name: 'Base32 ID Migration', result: result.details.base32Migration },
    { name: 'Note Sharding', result: result.details.noteSharding },
    { name: 'Media Hash Mapping', result: result.details.mediaHashMapping },
    { name: 'Media File Move', result: result.details.mediaFileMove },
    { name: 'Content References', result: result.details.contentReferences },
  ];

  for (const verification of verifications) {
    const status = verification.result.valid ? '✓' : '✗';
    const errorCount = verification.result.errors.length;
    const warningCount = verification.result.warnings.length;

    let suffix = '';
    if (errorCount > 0) {
      suffix = ` (${errorCount} error${errorCount > 1 ? 's' : ''})`;
    } else if (warningCount > 0) {
      suffix = ` (${warningCount} warning${warningCount > 1 ? 's' : ''})`;
    }

    lines.push(`${status} ${verification.name}${suffix}`);
  }
  lines.push('');

  // Errors
  if (result.errors.length > 0) {
    lines.push('───────────────────────────────────────────────────────────');
    lines.push(`ERRORS (${result.errors.length})`);
    lines.push('───────────────────────────────────────────────────────────');
    lines.push('');
    for (const error of result.errors) {
      lines.push(error);
    }
    lines.push('');
  }

  // Warnings
  if (result.warnings.length > 0) {
    lines.push('───────────────────────────────────────────────────────────');
    lines.push(`WARNINGS (${result.warnings.length})`);
    lines.push('───────────────────────────────────────────────────────────');
    lines.push('');
    for (const warning of result.warnings) {
      lines.push(warning);
    }
    lines.push('');
  }

  // Statistics
  lines.push('───────────────────────────────────────────────────────────');
  lines.push('MIGRATION STATISTICS');
  lines.push('───────────────────────────────────────────────────────────');
  lines.push('');

  const noteCount = Object.keys(idMap.notes).length;
  const folderCount = Object.keys(idMap.folders).length;
  const alreadyBase32 = Object.values(idMap.notes).filter((n) => n.alreadyBase32).length;

  lines.push(`Notes migrated:     ${noteCount}`);
  lines.push(`Already Base32:     ${alreadyBase32}`);
  lines.push(`Folders migrated:   ${folderCount}`);
  lines.push('');

  lines.push('═══════════════════════════════════════════════════════════');

  return lines.join('\n');
}
