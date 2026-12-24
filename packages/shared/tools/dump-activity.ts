#!/usr/bin/env npx ts-node
/**
 * dump-activity - Debug tool to inspect activity log files
 *
 * Usage: npx ts-node tools/dump-activity.ts [--json] [--validate] [--dedup] <activity-dir-or-file>
 *
 * Options:
 *   --json      Output in machine-readable JSON format
 *   --validate  Show format validation errors
 *   --dedup     Show deduplication analysis
 *
 * Outputs:
 * - Entry count per instance and item type
 * - Last 20 entries per file
 * - Summary statistics
 * - Format validation (with --validate)
 * - Deduplication analysis (with --dedup)
 *
 * Supports both formats:
 * - New: itemtype|itemid|sequenceno (e.g., "note|abc123|0", "media-note|xyz789|1")
 * - Legacy: noteId|instanceId_sequenceNumber
 */

import * as fs from 'fs';
import * as path from 'path';

type ActivityItemType = 'note' | 'task' | 'folder' | 'project' | 'media-note' | 'media-task';

interface ActivityEntry {
  // New format fields
  itemType?: ActivityItemType;
  itemId?: string;
  sequenceNumber: number;
  // Legacy format fields
  noteId?: string;
  instanceId?: string;
  // Common
  raw: string;
  isLegacy: boolean;
  isValid: boolean;
  error?: string;
}

interface ActivityLogDump {
  instanceId: string;
  file: string;
  entryCount: number;
  entries: ActivityEntry[];
}

interface ActivityDumpResult {
  path: string;
  isDirectory: boolean;
  logs: ActivityLogDump[];
  summary: {
    totalFiles: number;
    totalEntries: number;
    instanceIds: string[];
    itemTypeCounts: Record<string, number>;
    validEntries: number;
    invalidEntries: number;
    legacyEntries: number;
  };
  deduplication?: {
    totalUnique: number;
    totalDuplicates: number;
    duplicateGroups: Array<{
      key: string;
      count: number;
    }>;
  };
}

function parseActivityEntry(line: string): ActivityEntry {
  const parts = line.split('|');

  // Try new format first: itemtype|itemid|sequenceno
  if (parts.length === 3) {
    const itemType = parts[0] as ActivityItemType;
    const itemId = parts[1];
    const sequenceNumber = parseInt(parts[2], 10);

    // Validate
    const validItemTypes: ActivityItemType[] = [
      'note',
      'task',
      'folder',
      'project',
      'media-note',
      'media-task',
    ];
    const isValidType = validItemTypes.includes(itemType);
    const isValidSeq = !isNaN(sequenceNumber) && sequenceNumber >= 0;
    const isValidId = itemId !== undefined && itemId.length > 0;

    if (isValidType && isValidSeq && isValidId) {
      return {
        itemType,
        itemId,
        sequenceNumber,
        raw: line,
        isLegacy: false,
        isValid: true,
      };
    }

    // Invalid new format
    return {
      raw: line,
      sequenceNumber: sequenceNumber || 0,
      isLegacy: false,
      isValid: false,
      error: !isValidType
        ? `Invalid item type: ${itemType}`
        : !isValidSeq
          ? `Invalid sequence number: ${parts[2]}`
          : `Invalid item ID: ${itemId}`,
    };
  }

  // Try legacy format: noteId|instanceId_sequenceNumber
  if (parts.length === 2) {
    const noteId = parts[0];
    const refParts = parts[1].split('_');

    if (refParts.length >= 2) {
      // Instance ID might have underscores, sequence is always last
      const sequenceNumber = parseInt(refParts[refParts.length - 1], 10);
      const instanceId = refParts.slice(0, -1).join('_');

      if (!isNaN(sequenceNumber) && noteId && instanceId) {
        return {
          noteId,
          instanceId,
          sequenceNumber,
          raw: line,
          isLegacy: true,
          isValid: true,
        };
      }
    }

    // Invalid legacy format
    return {
      raw: line,
      sequenceNumber: 0,
      isLegacy: true,
      isValid: false,
      error: `Invalid legacy format: ${line}`,
    };
  }

  // Unknown format
  return {
    raw: line,
    sequenceNumber: 0,
    isLegacy: false,
    isValid: false,
    error: `Unknown format (expected 2 or 3 parts, got ${parts.length}): ${line}`,
  };
}

function parseActivityFile(filePath: string, maxEntries = 20): ActivityLogDump {
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split('\n').filter((l) => l.length > 0);

  const entries: ActivityEntry[] = [];
  for (const line of lines) {
    const entry = parseActivityEntry(line);
    entries.push(entry);
  }

  // Get instance ID from filename (e.g., "instance-123.log" -> "instance-123")
  const basename = path.basename(filePath);
  const instanceId = basename.endsWith('.log') ? basename.slice(0, -4) : basename;

  // Return last N entries
  const lastEntries = entries.slice(-maxEntries);

  return {
    instanceId,
    file: basename,
    entryCount: entries.length,
    entries: lastEntries,
  };
}

function parseActivityPath(inputPath: string, showDedup: boolean): ActivityDumpResult {
  const absolutePath = path.resolve(inputPath);

  if (!fs.existsSync(absolutePath)) {
    throw new Error(`Path not found: ${absolutePath}`);
  }

  const stat = fs.statSync(absolutePath);
  const isDirectory = stat.isDirectory();

  const logs: ActivityLogDump[] = [];

  if (isDirectory) {
    // Read all .log files in directory
    const files = fs.readdirSync(absolutePath);
    for (const file of files) {
      if (file.endsWith('.log')) {
        const filePath = path.join(absolutePath, file);
        logs.push(parseActivityFile(filePath));
      }
    }
  } else {
    // Single file
    logs.push(parseActivityFile(absolutePath));
  }

  const instanceIds = logs.map((l) => l.instanceId);
  const totalEntries = logs.reduce((sum, l) => sum + l.entryCount, 0);

  // Calculate statistics from all entries
  const allEntries = logs.flatMap((l) => l.entries);
  const itemTypeCounts: Record<string, number> = {};
  let validEntries = 0;
  let invalidEntries = 0;
  let legacyEntries = 0;

  for (const entry of allEntries) {
    if (entry.isValid) {
      validEntries++;
    } else {
      invalidEntries++;
    }

    if (entry.isLegacy) {
      legacyEntries++;
      itemTypeCounts['legacy-note'] = (itemTypeCounts['legacy-note'] || 0) + 1;
    } else if (entry.itemType) {
      itemTypeCounts[entry.itemType] = (itemTypeCounts[entry.itemType] || 0) + 1;
    }
  }

  // Deduplication analysis
  let deduplication;
  if (showDedup) {
    const seen = new Map<string, number>();
    for (const entry of allEntries) {
      if (!entry.isValid) continue;

      const key = entry.isLegacy
        ? `${entry.noteId}|${entry.instanceId}`
        : `${entry.itemType}|${entry.itemId}`;

      seen.set(key, (seen.get(key) || 0) + 1);
    }

    const duplicateGroups = Array.from(seen.entries())
      .filter(([_, count]) => count > 1)
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => b.count - a.count);

    const totalDuplicates = duplicateGroups.reduce((sum, g) => sum + (g.count - 1), 0);

    deduplication = {
      totalUnique: seen.size,
      totalDuplicates,
      duplicateGroups,
    };
  }

  return {
    path: absolutePath,
    isDirectory,
    logs,
    summary: {
      totalFiles: logs.length,
      totalEntries,
      instanceIds,
      itemTypeCounts,
      validEntries,
      invalidEntries,
      legacyEntries,
    },
    deduplication,
  };
}

function dumpActivity(
  inputPath: string,
  options: { json: boolean; validate: boolean; dedup: boolean }
): void {
  try {
    const result = parseActivityPath(inputPath, options.dedup);

    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    // Human-readable output
    console.log(`\n=== Activity Log Dump: ${path.basename(result.path)} ===`);
    console.log(`Path: ${result.path}`);
    console.log(`Type: ${result.isDirectory ? 'Directory' : 'File'}\n`);

    if (result.logs.length === 0) {
      console.log('No activity log files found.\n');
      return;
    }

    for (const log of result.logs) {
      console.log(`--- ${log.file} (${log.instanceId}) ---`);
      console.log(`Total entries: ${log.entryCount}`);

      if (log.entries.length === 0) {
        console.log('  (empty)\n');
        continue;
      }

      console.log(`Showing last ${log.entries.length} entries:\n`);

      for (const entry of log.entries) {
        const prefix = entry.isValid ? '✓' : '✗';
        const format = entry.isLegacy ? 'LEGACY' : 'NEW';

        if (entry.isValid) {
          if (entry.isLegacy) {
            console.log(
              `  ${prefix} [${format}] [${entry.sequenceNumber}] ${entry.noteId} (${entry.instanceId})`
            );
          } else {
            console.log(
              `  ${prefix} [${format}] [${entry.sequenceNumber}] ${entry.itemType}: ${entry.itemId}`
            );
          }
        } else if (options.validate) {
          console.log(`  ${prefix} [INVALID] ${entry.raw}`);
          if (entry.error) {
            console.log(`      Error: ${entry.error}`);
          }
        }
      }
      console.log('');
    }

    console.log('--- Summary ---');
    console.log(`Total files: ${result.summary.totalFiles}`);
    console.log(`Total entries: ${result.summary.totalEntries}`);
    console.log(`  Valid: ${result.summary.validEntries}`);
    console.log(`  Invalid: ${result.summary.invalidEntries}`);
    console.log(`  Legacy format: ${result.summary.legacyEntries}`);
    console.log(`Instances: ${result.summary.instanceIds.join(', ')}`);

    // Item type breakdown
    if (Object.keys(result.summary.itemTypeCounts).length > 0) {
      console.log('\n--- Item Type Breakdown ---');
      for (const [itemType, count] of Object.entries(result.summary.itemTypeCounts)) {
        console.log(`  ${itemType}: ${count}`);
      }
    }

    // Deduplication analysis
    if (result.deduplication) {
      console.log('\n--- Deduplication Analysis ---');
      console.log(`Unique items: ${result.deduplication.totalUnique}`);
      console.log(`Duplicate entries: ${result.deduplication.totalDuplicates}`);

      if (result.deduplication.duplicateGroups.length > 0) {
        console.log('\nTop duplicates:');
        const top10 = result.deduplication.duplicateGroups.slice(0, 10);
        for (const group of top10) {
          console.log(`  ${group.key}: ${group.count} occurrences (${group.count - 1} duplicates)`);
        }
      }
    }
  } catch (err) {
    if (options.json) {
      console.log(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
    } else {
      console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    }
    process.exit(1);
  }
}

// Main
const args = process.argv.slice(2);
const jsonFlag = args.includes('--json');
const validateFlag = args.includes('--validate');
const dedupFlag = args.includes('--dedup');
const fileArgs = args.filter((arg) => !arg.startsWith('--'));

if (fileArgs.length === 0) {
  console.log('Usage: npx ts-node tools/dump-activity.ts [options] <activity-dir-or-file>');
  console.log('\nDumps the contents of activity log files in human-readable format.');
  console.log('\nOptions:');
  console.log('  --json      Output in machine-readable JSON format');
  console.log('  --validate  Show format validation errors');
  console.log('  --dedup     Show deduplication analysis');
  console.log('\nSupported formats:');
  console.log('  New:    itemtype|itemid|sequenceno');
  console.log('  Legacy: noteId|instanceId_sequenceNumber');
  console.log('\nExamples:');
  console.log('  npx ts-node tools/dump-activity.ts /path/to/sd/activity');
  console.log('  npx ts-node tools/dump-activity.ts --validate --dedup /path/to/sd/activity');
  console.log('  npx ts-node tools/dump-activity.ts --json /path/to/sd/activity/instance-1.log');
  process.exit(0);
}

dumpActivity(fileArgs[0], {
  json: jsonFlag,
  validate: validateFlag,
  dedup: dedupFlag,
});
