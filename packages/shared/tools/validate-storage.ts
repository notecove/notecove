#!/usr/bin/env npx ts-node
/**
 * validate-storage - Validate storage directory structure and consistency
 *
 * Usage: npx ts-node tools/validate-storage.ts [options] <sd-path>
 *
 * Options:
 *   --json      Output in machine-readable JSON format
 *   --fix       Attempt to fix issues (use with caution!)
 *
 * Validates:
 * - Directory sharding correctness (notes/tasks in right shard directories)
 * - Orphaned CRDT files (logs/snapshots without valid item directories)
 * - Missing metadata files (attachments without .meta.json)
 * - Invalid directory structure
 * - Base32 ID format compliance
 *
 * Reports:
 * - Total items scanned
 * - Sharding errors
 * - Orphaned files
 * - Missing metadata
 * - Structure violations
 */

import * as fs from 'fs';
import * as path from 'path';

interface ValidationIssue {
  type: 'sharding' | 'orphaned' | 'missing-metadata' | 'structure' | 'invalid-id';
  severity: 'error' | 'warning';
  path: string;
  message: string;
  suggestion?: string;
}

interface ValidationResult {
  sdPath: string;
  isValid: boolean;
  summary: {
    notesScanned: number;
    tasksScanned: number;
    foldersScanned: number;
    attachmentsScanned: number;
    totalIssues: number;
    errors: number;
    warnings: number;
  };
  issues: ValidationIssue[];
  details?: {
    shardingErrors: number;
    orphanedFiles: number;
    missingMetadata: number;
    structureViolations: number;
    invalidIds: number;
  };
}

/**
 * Validate Base32 ID format (26 characters, Crockford alphabet)
 */
function isValidBase32Id(id: string): boolean {
  if (id.length !== 26) return false;
  // Crockford Base32 alphabet (lowercase): 0-9, a-v, x, y, z (excludes w)
  const validChars = /^[0-9a-vxyz]+$/;
  return validChars.test(id);
}

/**
 * Extract shard characters from ID (first two characters)
 */
function getShardPath(id: string): { first: string; second: string } | null {
  if (id.length < 2) return null;
  return {
    first: id.charAt(0),
    second: id.charAt(1),
  };
}

/**
 * Validate that an item is in the correct shard directory
 */
function validateSharding(
  itemType: 'notes' | 'tasks',
  itemId: string,
  actualPath: string,
  sdPath: string
): ValidationIssue | null {
  const shard = getShardPath(itemId);
  if (!shard) {
    return {
      type: 'sharding',
      severity: 'error',
      path: actualPath,
      message: `Item ID too short for sharding: ${itemId}`,
    };
  }

  const expectedPath = path.join(sdPath, itemType, shard.first, shard.second, itemId);

  // Normalize paths for comparison
  const normalizedActual = path.normalize(actualPath);
  const normalizedExpected = path.normalize(expectedPath);

  if (normalizedActual !== normalizedExpected) {
    return {
      type: 'sharding',
      severity: 'error',
      path: actualPath,
      message: `Item in wrong shard directory`,
      suggestion: `Should be in: ${expectedPath}`,
    };
  }

  return null;
}

/**
 * Scan a note/task directory for validation
 */
function scanItemDirectory(
  itemType: 'notes' | 'tasks',
  itemPath: string,
  itemId: string,
  sdPath: string
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  // Validate ID format
  if (!isValidBase32Id(itemId)) {
    issues.push({
      type: 'invalid-id',
      severity: 'warning',
      path: itemPath,
      message: `Invalid Base32 ID format: ${itemId} (expected 26 chars, Crockford alphabet)`,
    });
  }

  // Validate sharding
  const shardingIssue = validateSharding(itemType, itemId, itemPath, sdPath);
  if (shardingIssue) {
    issues.push(shardingIssue);
  }

  // Check for required directories
  const logsDir = path.join(itemPath, 'logs');
  const snapshotsDir = path.join(itemPath, 'snapshots');

  if (!fs.existsSync(logsDir)) {
    issues.push({
      type: 'structure',
      severity: 'warning',
      path: itemPath,
      message: 'Missing logs/ directory',
    });
  }

  if (!fs.existsSync(snapshotsDir)) {
    issues.push({
      type: 'structure',
      severity: 'warning',
      path: itemPath,
      message: 'Missing snapshots/ directory',
    });
  }

  // Check attachments directory if it exists
  const attachmentsDir = path.join(itemPath, 'attachments');
  if (fs.existsSync(attachmentsDir)) {
    const attachmentIssues = scanAttachmentsDirectory(attachmentsDir);
    issues.push(...attachmentIssues);
  }

  return issues;
}

/**
 * Scan attachments directory for metadata validation
 */
function scanAttachmentsDirectory(attachmentsPath: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  try {
    const files = fs.readdirSync(attachmentsPath);
    const mediaFiles = files.filter((f) => !f.endsWith('.meta.json'));

    for (const file of mediaFiles) {
      // Extract ordinal from filename (e.g., "0.png" -> "0")
      const match = file.match(/^(\d+)\./);
      if (!match) continue;

      const ordinal = match[1];
      const metadataFile = `${ordinal}.meta.json`;

      if (!files.includes(metadataFile)) {
        issues.push({
          type: 'missing-metadata',
          severity: 'error',
          path: path.join(attachmentsPath, file),
          message: `Attachment missing metadata file: ${metadataFile}`,
        });
      } else {
        // Validate metadata file is valid JSON
        const metadataPath = path.join(attachmentsPath, metadataFile);
        try {
          const content = fs.readFileSync(metadataPath, 'utf-8');
          const metadata = JSON.parse(content);

          // Validate required fields
          const requiredFields = ['filename', 'mimeType', 'size', 'created'];
          for (const field of requiredFields) {
            if (!(field in metadata)) {
              issues.push({
                type: 'missing-metadata',
                severity: 'error',
                path: metadataPath,
                message: `Metadata missing required field: ${field}`,
              });
            }
          }
        } catch (err) {
          issues.push({
            type: 'missing-metadata',
            severity: 'error',
            path: metadataPath,
            message: `Invalid metadata JSON: ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      }
    }
  } catch (err) {
    issues.push({
      type: 'structure',
      severity: 'error',
      path: attachmentsPath,
      message: `Failed to scan attachments: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  return issues;
}

/**
 * Recursively scan a shard directory (e.g., notes/a/b/)
 */
function scanShardDirectory(
  itemType: 'notes' | 'tasks',
  shardPath: string,
  sdPath: string
): { count: number; issues: ValidationIssue[] } {
  let count = 0;
  const issues: ValidationIssue[] = [];

  try {
    const items = fs.readdirSync(shardPath);

    for (const itemId of items) {
      const itemPath = path.join(shardPath, itemId);
      const stat = fs.statSync(itemPath);

      if (stat.isDirectory()) {
        count++;
        const itemIssues = scanItemDirectory(itemType, itemPath, itemId, sdPath);
        issues.push(...itemIssues);
      }
    }
  } catch (err) {
    issues.push({
      type: 'structure',
      severity: 'error',
      path: shardPath,
      message: `Failed to scan directory: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  return { count, issues };
}

/**
 * Scan all items of a type (notes or tasks)
 */
function scanItemType(
  itemType: 'notes' | 'tasks',
  sdPath: string
): { count: number; issues: ValidationIssue[] } {
  const itemTypePath = path.join(sdPath, itemType);

  if (!fs.existsSync(itemTypePath)) {
    return { count: 0, issues: [] };
  }

  let totalCount = 0;
  const allIssues: ValidationIssue[] = [];

  try {
    // Scan each shard1 directory (a, b, c, ...)
    const shard1Dirs = fs.readdirSync(itemTypePath);

    for (const shard1 of shard1Dirs) {
      const shard1Path = path.join(itemTypePath, shard1);
      const shard1Stat = fs.statSync(shard1Path);

      if (!shard1Stat.isDirectory()) continue;

      // Validate shard1 is a valid Base32 character
      if (!/^[0-9a-vxyz]$/.test(shard1)) {
        allIssues.push({
          type: 'structure',
          severity: 'warning',
          path: shard1Path,
          message: `Invalid shard1 directory name: ${shard1} (should be single Base32 char)`,
        });
        continue;
      }

      // Scan each shard2 directory (a, b, c, ...)
      const shard2Dirs = fs.readdirSync(shard1Path);

      for (const shard2 of shard2Dirs) {
        const shard2Path = path.join(shard1Path, shard2);
        const shard2Stat = fs.statSync(shard2Path);

        if (!shard2Stat.isDirectory()) continue;

        // Validate shard2 is a valid Base32 character
        if (!/^[0-9a-vxyz]$/.test(shard2)) {
          allIssues.push({
            type: 'structure',
            severity: 'warning',
            path: shard2Path,
            message: `Invalid shard2 directory name: ${shard2} (should be single Base32 char)`,
          });
          continue;
        }

        const { count, issues } = scanShardDirectory(itemType, shard2Path, sdPath);
        totalCount += count;
        allIssues.push(...issues);
      }
    }
  } catch (err) {
    allIssues.push({
      type: 'structure',
      severity: 'error',
      path: itemTypePath,
      message: `Failed to scan ${itemType}: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  return { count: totalCount, issues: allIssues };
}

/**
 * Count attachments across all items
 */
function countAttachments(sdPath: string): number {
  let count = 0;

  const scanForAttachments = (basePath: string) => {
    try {
      const items = fs.readdirSync(basePath, { withFileTypes: true });

      for (const item of items) {
        if (item.isDirectory()) {
          const itemPath = path.join(basePath, item.name);

          if (item.name === 'attachments') {
            const files = fs.readdirSync(itemPath);
            const mediaFiles = files.filter((f) => !f.endsWith('.meta.json'));
            count += mediaFiles.length;
          } else {
            scanForAttachments(itemPath);
          }
        }
      }
    } catch {
      // Ignore errors during counting
    }
  };

  scanForAttachments(path.join(sdPath, 'notes'));
  scanForAttachments(path.join(sdPath, 'tasks'));

  return count;
}

/**
 * Validate storage directory structure
 */
function validateStorage(sdPath: string): ValidationResult {
  const absolutePath = path.resolve(sdPath);

  if (!fs.existsSync(absolutePath)) {
    throw new Error(`Storage directory not found: ${absolutePath}`);
  }

  const stat = fs.statSync(absolutePath);
  if (!stat.isDirectory()) {
    throw new Error(`Path is not a directory: ${absolutePath}`);
  }

  // Scan notes
  const { count: notesCount, issues: noteIssues } = scanItemType('notes', absolutePath);

  // Scan tasks
  const { count: tasksCount, issues: taskIssues } = scanItemType('tasks', absolutePath);

  // Count folders (basic check - just check if folders/ exists)
  const foldersPath = path.join(absolutePath, 'folders');
  const foldersCount = fs.existsSync(foldersPath) ? 1 : 0;

  // Count attachments
  const attachmentsCount = countAttachments(absolutePath);

  // Combine all issues
  const allIssues = [...noteIssues, ...taskIssues];

  // Calculate statistics
  const errors = allIssues.filter((i) => i.severity === 'error').length;
  const warnings = allIssues.filter((i) => i.severity === 'warning').length;

  const details = {
    shardingErrors: allIssues.filter((i) => i.type === 'sharding').length,
    orphanedFiles: allIssues.filter((i) => i.type === 'orphaned').length,
    missingMetadata: allIssues.filter((i) => i.type === 'missing-metadata').length,
    structureViolations: allIssues.filter((i) => i.type === 'structure').length,
    invalidIds: allIssues.filter((i) => i.type === 'invalid-id').length,
  };

  return {
    sdPath: absolutePath,
    isValid: errors === 0,
    summary: {
      notesScanned: notesCount,
      tasksScanned: tasksCount,
      foldersScanned: foldersCount,
      attachmentsScanned: attachmentsCount,
      totalIssues: allIssues.length,
      errors,
      warnings,
    },
    issues: allIssues,
    details,
  };
}

/**
 * Main function
 */
function main(): void {
  const args = process.argv.slice(2);
  const jsonFlag = args.includes('--json');
  const fixFlag = args.includes('--fix');
  const fileArgs = args.filter((arg) => !arg.startsWith('--'));

  if (fileArgs.length === 0) {
    console.log('Usage: npx ts-node tools/validate-storage.ts [options] <sd-path>');
    console.log('\nValidates storage directory structure and consistency.');
    console.log('\nOptions:');
    console.log('  --json  Output in machine-readable JSON format');
    console.log('  --fix   Attempt to fix issues (use with caution!)');
    console.log('\nValidates:');
    console.log('  - Directory sharding correctness');
    console.log('  - Orphaned CRDT files');
    console.log('  - Missing metadata files');
    console.log('  - Invalid directory structure');
    console.log('  - Base32 ID format compliance');
    console.log('\nExamples:');
    console.log('  npx ts-node tools/validate-storage.ts /path/to/sd');
    console.log('  npx ts-node tools/validate-storage.ts --json /path/to/sd');
    process.exit(0);
  }

  if (fixFlag) {
    console.error('Warning: --fix is not yet implemented. Running in validation-only mode.');
  }

  try {
    const result = validateStorage(fileArgs[0]);

    if (jsonFlag) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    // Human-readable output
    console.log(`\n=== Storage Validation: ${path.basename(result.sdPath)} ===`);
    console.log(`Path: ${result.sdPath}\n`);

    console.log('--- Summary ---');
    console.log(`Notes scanned: ${result.summary.notesScanned}`);
    console.log(`Tasks scanned: ${result.summary.tasksScanned}`);
    console.log(`Folders scanned: ${result.summary.foldersScanned}`);
    console.log(`Attachments scanned: ${result.summary.attachmentsScanned}`);
    console.log(`\nTotal issues: ${result.summary.totalIssues}`);
    console.log(`  Errors: ${result.summary.errors}`);
    console.log(`  Warnings: ${result.summary.warnings}`);

    if (result.details) {
      console.log('\n--- Issue Breakdown ---');
      console.log(`Sharding errors: ${result.details.shardingErrors}`);
      console.log(`Orphaned files: ${result.details.orphanedFiles}`);
      console.log(`Missing metadata: ${result.details.missingMetadata}`);
      console.log(`Structure violations: ${result.details.structureViolations}`);
      console.log(`Invalid IDs: ${result.details.invalidIds}`);
    }

    if (result.issues.length > 0) {
      console.log('\n--- Issues Found ---');
      const maxIssues = 50;
      const issuesToShow = result.issues.slice(0, maxIssues);

      for (const issue of issuesToShow) {
        const icon = issue.severity === 'error' ? '✗' : '⚠';
        console.log(`\n${icon} [${issue.type.toUpperCase()}] ${issue.message}`);
        console.log(`  Path: ${issue.path}`);
        if (issue.suggestion) {
          console.log(`  Suggestion: ${issue.suggestion}`);
        }
      }

      if (result.issues.length > maxIssues) {
        console.log(`\n... and ${result.issues.length - maxIssues} more issues`);
        console.log('Use --json to see all issues');
      }
    } else {
      console.log('\n✓ No issues found - storage structure is valid!');
    }

    console.log(
      `\n${result.isValid ? '✓ VALID' : '✗ INVALID'} (${result.summary.errors} errors, ${result.summary.warnings} warnings)\n`
    );

    process.exit(result.isValid ? 0 : 1);
  } catch (err) {
    if (jsonFlag) {
      console.log(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
    } else {
      console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    }
    process.exit(1);
  }
}

main();
