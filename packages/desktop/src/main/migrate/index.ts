#!/usr/bin/env node
/**
 * NoteCove Migration Tool
 *
 * CLI tool for migrating storage directories from legacy format to new format:
 * - Base64 IDs → Base32 IDs (26-char Crockford)
 * - Flat note structure → Sharded structure ({SD}/notes/{a}/{b}/{noteId}/)
 * - Hash-based media → Ordinal-based media with metadata
 *
 * Usage:
 *   npx ts-node src/main/migrate/index.ts --sd <path> [options]
 *
 * @see plans/separate-task-storage/PLAN.md Phase 13
 */

import { parseMigrateArgs, validateMigrateOptions, printUsage } from './cli';
import { runPreMigrationValidation, runPostMigrationValidation } from './validation';
import { MigrationLog } from './log';
import { ProgressReporter } from './progress';
import { createIdMapping } from './id-mapping';
import { renameNoteDirectories, verifyNoteRenames } from './rename-notes';
import { updateFolderTree, verifyFolderTreeMigration } from './update-folder-tree';
import { updateNoteMetadata, verifyNoteMetadataMigration } from './update-note-metadata';
import { verifyBase32Migration, generateMigrationReport } from './verify-base32-migration';
import { shardNoteDirectories, verifyNoteSharding } from './shard-notes';
import { buildMediaHashMapping } from './map-media-hash';
import { moveMediaFiles, verifyMediaFileMove } from './move-media-files';
import { updateContentReferences, verifyContentReferences } from './update-content-references';
import {
  runComprehensiveMigrationVerification,
  generateComprehensiveVerificationReport,
} from './comprehensive-verification';
import { generateBase32Id } from '@notecove/shared';
import type { MigrationStats, IdMigrationMap } from './types';

/**
 * Main migration function
 */
async function main(): Promise<void> {
  // Parse CLI arguments
  const options = parseMigrateArgs(process.argv.slice(2));

  // Validate options
  const errors = validateMigrateOptions(options);
  if (errors.length > 0) {
    for (const error of errors) {
      console.error(`Error: ${error}`);
    }
    console.error('');
    printUsage();
    process.exit(1);
  }

  // Initialize progress reporter
  const progress = new ProgressReporter(options.verbose);

  // Print dry-run notice if applicable
  if (options.dryRun) {
    progress.printDryRunNotice();
  }

  progress.header('NoteCove Migration Tool');
  progress.info(`Storage directory: ${options.sdPath}`);
  if (options.profileId) {
    progress.info(`Profile ID: ${options.profileId}`);
  }
  progress.info(`Mode: ${options.dryRun ? 'Dry run' : 'Live migration'}`);
  progress.info(`Resume: ${options.resume ? 'Yes' : 'No'}`);

  // Run pre-migration validation
  const preValidation = await runPreMigrationValidation(options.sdPath);
  progress.printPreValidation(preValidation);

  if (!preValidation.valid) {
    progress.error('Migration cannot proceed due to validation errors.');
    process.exit(1);
  }

  // Confirm before proceeding (unless --yes flag)
  if (!options.yes && !options.dryRun) {
    const confirmed = await progress.confirm('Proceed with migration?');
    if (!confirmed) {
      progress.info('Migration cancelled by user.');
      process.exit(0);
    }
  }

  // Initialize migration log
  const migrationLog = new MigrationLog(options.sdPath);
  await migrationLog.initialize(options.resume);

  if (options.resume) {
    progress.info(`Resuming from ${migrationLog.getCompletedCount()} completed operations`);
  }

  // Initialize stats
  const stats: MigrationStats = {
    totalNotes: preValidation.noteCount,
    notesMigrated: 0,
    notesSharded: 0,
    totalFolders: preValidation.folderCount,
    foldersMigrated: 0,
    totalMediaFiles: preValidation.mediaFileCount,
    mediaFilesMigrated: 0,
    notesFailed: 0,
    foldersFailed: 0,
    mediaFilesFailed: 0,
    startTime: Date.now(),
  };

  let idMap: IdMigrationMap | null = null;

  try {
    // Phase 1: Create ID mapping (Base64 → Base32)
    progress.startPhase('Phase 1: Creating ID mapping');
    const progressCallback = (current: number, total: number, message?: string) => {
      progress.progress(current, total, message);
    };

    idMap = await createIdMapping(options.sdPath, options.profileId, migrationLog, {
      dryRun: options.dryRun,
      verbose: options.verbose,
      onProgress: progressCallback,
    });

    progress.finishProgress();
    const noteCount = Object.keys(idMap.notes).length;
    const folderCount = Object.keys(idMap.folders).length;
    const alreadyBase32 = Object.values(idMap.notes).filter((n) => n.alreadyBase32).length;

    progress.info(`Found ${noteCount} notes (${alreadyBase32} already Base32)`);
    progress.info(`Found ${folderCount} folders`);
    progress.endPhase();

    // Phase 2: Rename note directories to Base32 IDs
    progress.startPhase('Phase 2: Renaming note directories');

    if (!idMap) {
      progress.error('ID mapping not available');
      throw new Error('ID mapping required for Phase 2');
    }

    const renameResults = await renameNoteDirectories(options.sdPath, idMap, migrationLog, {
      dryRun: options.dryRun,
      verbose: options.verbose,
      onProgress: progressCallback,
    });

    progress.finishProgress();
    stats.notesMigrated = renameResults.renamed;
    stats.notesFailed = renameResults.failed;

    progress.info(`Renamed ${renameResults.renamed} notes`);
    progress.info(`Skipped ${renameResults.skipped} notes`);
    if (renameResults.failed > 0) {
      progress.warn(`Failed to rename ${renameResults.failed} notes`);
    }

    // Verify renames
    if (!options.dryRun && renameResults.failed === 0) {
      const verification = await verifyNoteRenames(options.sdPath, idMap);
      if (!verification.valid) {
        progress.error('Note rename verification failed');
        for (const error of verification.errors) {
          progress.error(`  ${error}`);
        }
        throw new Error('Note rename verification failed');
      }
      progress.success('Note rename verification passed');
    }

    progress.endPhase();

    // Phase 3: Update folder tree CRDT
    progress.startPhase('Phase 3: Updating folder tree CRDT');

    if (!idMap) {
      progress.error('ID mapping not available');
      throw new Error('ID mapping required for Phase 3');
    }

    // Generate a migration instance ID
    const migrationInstanceId = generateBase32Id();

    const folderTreeResult = await updateFolderTree(options.sdPath, idMap, migrationLog, {
      dryRun: options.dryRun,
      verbose: options.verbose,
      profileId: options.profileId,
      instanceId: migrationInstanceId,
    });

    if (!folderTreeResult.success) {
      progress.error(`Folder tree update failed: ${folderTreeResult.error}`);
      throw new Error('Folder tree update failed');
    }

    stats.foldersMigrated = folderTreeResult.foldersUpdated;

    progress.info(`Updated ${folderTreeResult.foldersUpdated} folders`);

    // Verify folder tree
    if (!options.dryRun && folderTreeResult.foldersUpdated > 0) {
      const verification = await verifyFolderTreeMigration(
        options.sdPath,
        idMap,
        options.profileId
      );
      if (!verification.valid) {
        progress.error('Folder tree verification failed');
        for (const error of verification.errors) {
          progress.error(`  ${error}`);
        }
        throw new Error('Folder tree verification failed');
      }
      progress.success('Folder tree verification passed');
    }

    progress.endPhase();

    // Phase 4: Update note metadata with Base32 folder references
    progress.startPhase('Phase 4: Updating note metadata');

    if (!idMap) {
      progress.error('ID mapping not available');
      throw new Error('ID mapping required for Phase 4');
    }

    const noteMetadataResult = await updateNoteMetadata(options.sdPath, idMap, migrationLog, {
      dryRun: options.dryRun,
      verbose: options.verbose,
      profileId: options.profileId,
      instanceId: migrationInstanceId,
      onProgress: progressCallback,
    });

    progress.finishProgress();

    if (!noteMetadataResult.success) {
      progress.error(`Note metadata update failed: ${noteMetadataResult.error}`);
      throw new Error('Note metadata update failed');
    }

    progress.info(`Updated ${noteMetadataResult.notesUpdated} notes`);

    // Verify note metadata
    if (!options.dryRun && noteMetadataResult.notesUpdated > 0) {
      const verification = await verifyNoteMetadataMigration(
        options.sdPath,
        idMap,
        options.profileId
      );
      if (!verification.valid) {
        progress.error('Note metadata verification failed');
        for (const error of verification.errors) {
          progress.error(`  ${error}`);
        }
        throw new Error('Note metadata verification failed');
      }
      progress.success('Note metadata verification passed');
    }

    progress.endPhase();

    // Comprehensive Base32 verification (after all ID migrations)
    if (!options.dryRun) {
      progress.startPhase('Verifying Base32 ID migration');

      if (!idMap) {
        progress.error('ID mapping not available');
        throw new Error('ID mapping required for verification');
      }

      const verificationResult = await verifyBase32Migration(
        options.sdPath,
        idMap,
        options.profileId
      );

      // Generate and display report
      const report = generateMigrationReport(verificationResult, idMap);
      console.log('\n' + report + '\n');

      if (!verificationResult.valid) {
        progress.error('Base32 ID migration verification failed');
        throw new Error('Base32 ID migration verification failed');
      }

      progress.success('Base32 ID migration verification passed');
      progress.endPhase();
    }

    // Phase 5: Shard note directories
    progress.startPhase('Phase 5: Sharding note directories');

    if (!idMap) {
      progress.error('ID mapping not available');
      throw new Error('ID mapping required for Phase 5');
    }

    const shardResult = await shardNoteDirectories(options.sdPath, idMap, migrationLog, {
      dryRun: options.dryRun,
      verbose: options.verbose,
      onProgress: progressCallback,
    });

    progress.finishProgress();

    if (!shardResult.success) {
      progress.error(`Note sharding failed: ${shardResult.error}`);
      throw new Error('Note sharding failed');
    }

    stats.notesSharded = shardResult.notesSharded;

    progress.info(`Sharded ${shardResult.notesSharded} notes`);
    if (shardResult.notesAlreadySharded > 0) {
      progress.info(`${shardResult.notesAlreadySharded} notes already sharded`);
    }
    if (shardResult.notesFailed > 0) {
      progress.warn(`${shardResult.notesFailed} notes failed to shard`);
    }

    // Verify sharding
    if (!options.dryRun && shardResult.notesSharded > 0) {
      const verification = await verifyNoteSharding(options.sdPath, idMap);
      if (!verification.valid) {
        progress.error('Note sharding verification failed');
        for (const error of verification.errors) {
          progress.error(`  ${error}`);
        }
        throw new Error('Note sharding verification failed');
      }
      progress.success('Note sharding verification passed');
    }

    progress.endPhase();

    // Phase 6: Build media hash mapping
    progress.startPhase('Phase 6: Building media hash mapping');

    if (!idMap) {
      progress.error('ID mapping not available');
      throw new Error('ID mapping required for Phase 6');
    }

    const mediaHashResult = await buildMediaHashMapping(options.sdPath, idMap, migrationLog, {
      dryRun: options.dryRun,
      verbose: options.verbose,
      profileId: options.profileId,
      onProgress: progressCallback,
    });

    progress.finishProgress();

    if (!mediaHashResult.success) {
      progress.error(`Media hash mapping failed: ${mediaHashResult.error}`);
      throw new Error('Media hash mapping failed');
    }

    stats.totalMediaFiles = mediaHashResult.totalMediaFiles;

    progress.info(`Mapped ${mediaHashResult.mediaFilesMapped} media files`);
    if (mediaHashResult.orphanedMediaFiles > 0) {
      progress.warn(
        `Found ${mediaHashResult.orphanedMediaFiles} orphaned media files (not referenced in any note)`
      );
    }

    progress.endPhase();

    // Phase 7: Move media files to new structure
    progress.startPhase('Phase 7: Moving media files');

    const moveMediaResult = await moveMediaFiles(options.sdPath, migrationLog, {
      dryRun: options.dryRun,
      verbose: options.verbose,
      onProgress: progressCallback,
    });

    progress.finishProgress();

    if (!moveMediaResult.success) {
      progress.error(`Media file moving failed: ${moveMediaResult.error}`);
      throw new Error('Media file moving failed');
    }

    stats.mediaFilesMigrated = moveMediaResult.mediaFilesMoved;

    progress.info(`Moved ${moveMediaResult.mediaFilesMoved} media files`);
    if (moveMediaResult.mediaFilesSkipped > 0) {
      progress.info(
        `Skipped ${moveMediaResult.mediaFilesSkipped} files (already moved or missing)`
      );
    }
    if (moveMediaResult.mediaFilesFailed > 0) {
      progress.warn(`${moveMediaResult.mediaFilesFailed} media files failed to move`);
    }

    // Verify media file moves
    if (!options.dryRun && moveMediaResult.mediaFilesMoved > 0) {
      const verification = await verifyMediaFileMove(options.sdPath);
      if (!verification.valid) {
        progress.error('Media file move verification failed');
        for (const error of verification.errors) {
          progress.error(`  ${error}`);
        }
        throw new Error('Media file move verification failed');
      }
      progress.success('Media file move verification passed');
    }

    progress.endPhase();

    // Phase 8: Update note content references
    progress.startPhase('Phase 8: Updating content references');

    if (!idMap) {
      progress.error('ID mapping not available');
      throw new Error('ID mapping required for Phase 8');
    }

    const updateContentResult = await updateContentReferences(
      options.sdPath,
      idMap,
      migrationLog,
      {
        dryRun: options.dryRun,
        verbose: options.verbose,
        profileId: options.profileId,
        instanceId: migrationInstanceId,
        onProgress: progressCallback,
      }
    );

    progress.finishProgress();

    if (!updateContentResult.success) {
      progress.error(`Content reference update failed: ${updateContentResult.error}`);
      throw new Error('Content reference update failed');
    }

    progress.info(`Updated ${updateContentResult.notesUpdated} notes`);
    progress.info(`Replaced ${updateContentResult.referencesUpdated} media references`);

    // Verify content reference updates
    if (!options.dryRun && updateContentResult.notesUpdated > 0) {
      const verification = await verifyContentReferences(options.sdPath, idMap);
      if (!verification.valid) {
        progress.error('Content reference verification failed');
        for (const error of verification.errors) {
          progress.error(`  ${error}`);
        }
        throw new Error('Content reference verification failed');
      }
      progress.success('Content reference verification passed');
    }

    progress.endPhase();

    // Record end time
    stats.endTime = Date.now();

    // Comprehensive verification (runs all individual verifications)
    if (!options.dryRun) {
      progress.startPhase('Final Verification: Comprehensive migration check');

      if (!idMap) {
        progress.error('ID mapping not available');
        throw new Error('ID mapping required for comprehensive verification');
      }

      const comprehensiveResult = await runComprehensiveMigrationVerification(
        options.sdPath,
        idMap,
        options.profileId
      );

      // Generate and display comprehensive report
      const comprehensiveReport = generateComprehensiveVerificationReport(
        comprehensiveResult,
        idMap
      );
      console.log('\n' + comprehensiveReport + '\n');

      if (!comprehensiveResult.valid) {
        progress.error('Comprehensive verification failed');
        throw new Error('Comprehensive verification failed');
      }

      progress.success('Comprehensive verification passed');
      progress.endPhase();
    }

    // Run post-migration validation
    const postValidation = await runPostMigrationValidation(options.sdPath, idMap);
    progress.printPostValidation(postValidation);

    // Print final stats
    progress.printStats(stats);

    if (options.dryRun) {
      progress.success('Dry run completed successfully');
    } else if (postValidation.valid) {
      progress.success('Migration completed successfully');
    } else {
      progress.warn('Migration completed with some issues');
      process.exit(1);
    }
  } catch (error) {
    progress.error(`Migration failed: ${error instanceof Error ? error.message : String(error)}`);
    progress.info(`Check ${migrationLog.getLogPath()} for details`);
    process.exit(1);
  } finally {
    await migrationLog.close();
  }
}

// Run main function
main().catch((error) => {
  console.error('Unhandled error:', error);
  process.exit(1);
});
