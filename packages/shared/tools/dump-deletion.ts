#!/usr/bin/env npx ts-node
/**
 * dump-deletion - Debug tool to inspect deletion log files
 *
 * Usage: npx ts-node tools/dump-deletion.ts [options] <deletion-dir-or-file>
 *
 * Options:
 *   --json      Output in machine-readable JSON format
 *   --validate  Show format validation errors
 *   --conflicts Show potential vector clock conflicts
 *
 * Outputs:
 * - Deletion entries per file
 * - Vector clock states
 * - Summary statistics
 * - Format validation (with --validate)
 * - Conflict detection (with --conflicts)
 *
 * Deletion log format (JSON):
 * {
 *   "itemType": "note" | "task" | "folder",
 *   "itemId": "abc123",
 *   "timestamp": 1234567890,
 *   "vectorClock": {
 *     "instance-1": 42,
 *     "instance-2": 15
 *   }
 * }
 */

import * as fs from 'fs';
import * as path from 'path';

type DeletionItemType = 'note' | 'task' | 'folder';

interface VectorClock {
  [instanceId: string]: number;
}

interface DeletionEntry {
  itemType: DeletionItemType;
  itemId: string;
  timestamp: number;
  vectorClock: VectorClock;
  // Validation
  isValid: boolean;
  error?: string;
  // Metadata
  filePath?: string;
  lineNumber?: number;
}

interface DeletionLogDump {
  file: string;
  entryCount: number;
  entries: DeletionEntry[];
  vectorClockSummary: {
    instances: string[];
    maxClockValues: Record<string, number>;
  };
}

interface DeletionDumpResult {
  path: string;
  isDirectory: boolean;
  logs: DeletionLogDump[];
  summary: {
    totalFiles: number;
    totalEntries: number;
    itemTypeCounts: Record<string, number>;
    validEntries: number;
    invalidEntries: number;
    uniqueItems: number;
    allInstances: string[];
  };
  conflicts?: Array<{
    itemType: string;
    itemId: string;
    occurrences: number;
    timestamps: number[];
  }>;
}

function parseDeletionEntry(
  line: string,
  filePath: string,
  lineNumber: number
): DeletionEntry | null {
  try {
    const parsed = JSON.parse(line);

    // Validate required fields
    const itemType = parsed.itemType as DeletionItemType;
    const itemId = parsed.itemId as string;
    const timestamp = parsed.timestamp as number;
    const vectorClock = parsed.vectorClock as VectorClock;

    // Validation
    const validItemTypes: DeletionItemType[] = ['note', 'task', 'folder'];
    const isValidType = validItemTypes.includes(itemType);
    const isValidId = typeof itemId === 'string' && itemId.length > 0;
    const isValidTimestamp = typeof timestamp === 'number' && timestamp > 0;
    const isValidVectorClock =
      typeof vectorClock === 'object' &&
      vectorClock !== null &&
      Object.values(vectorClock).every((v) => typeof v === 'number' && v >= 0);

    if (!isValidType || !isValidId || !isValidTimestamp || !isValidVectorClock) {
      return {
        itemType: itemType || 'note',
        itemId: itemId || '',
        timestamp: timestamp || 0,
        vectorClock: vectorClock || {},
        isValid: false,
        error: !isValidType
          ? `Invalid item type: ${itemType}`
          : !isValidId
            ? `Invalid item ID: ${itemId}`
            : !isValidTimestamp
              ? `Invalid timestamp: ${timestamp}`
              : `Invalid vector clock`,
        filePath,
        lineNumber,
      };
    }

    return {
      itemType,
      itemId,
      timestamp,
      vectorClock,
      isValid: true,
      filePath,
      lineNumber,
    };
  } catch (err) {
    // JSON parse error or missing fields
    return {
      itemType: 'note',
      itemId: '',
      timestamp: 0,
      vectorClock: {},
      isValid: false,
      error: err instanceof Error ? err.message : String(err),
      filePath,
      lineNumber,
    };
  }
}

function parseDeletionFile(filePath: string): DeletionLogDump {
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split('\n').filter((l) => l.trim().length > 0);

  const entries: DeletionEntry[] = [];
  const vectorClockSummary: {
    instances: Set<string>;
    maxClockValues: Record<string, number>;
  } = {
    instances: new Set(),
    maxClockValues: {},
  };

  for (let i = 0; i < lines.length; i++) {
    const entry = parseDeletionEntry(lines[i], filePath, i + 1);
    if (entry) {
      entries.push(entry);

      // Track vector clock instances and max values
      if (entry.isValid) {
        for (const [instanceId, clockValue] of Object.entries(entry.vectorClock)) {
          vectorClockSummary.instances.add(instanceId);
          vectorClockSummary.maxClockValues[instanceId] = Math.max(
            vectorClockSummary.maxClockValues[instanceId] || 0,
            clockValue
          );
        }
      }
    }
  }

  const basename = path.basename(filePath);

  return {
    file: basename,
    entryCount: entries.length,
    entries,
    vectorClockSummary: {
      instances: Array.from(vectorClockSummary.instances),
      maxClockValues: vectorClockSummary.maxClockValues,
    },
  };
}

function parseDeletionPath(inputPath: string, showConflicts: boolean): DeletionDumpResult {
  const absolutePath = path.resolve(inputPath);

  if (!fs.existsSync(absolutePath)) {
    throw new Error(`Path not found: ${absolutePath}`);
  }

  const stat = fs.statSync(absolutePath);
  const isDirectory = stat.isDirectory();

  const logs: DeletionLogDump[] = [];

  if (isDirectory) {
    // Read all .jsonl files in directory
    const files = fs.readdirSync(absolutePath);
    for (const file of files) {
      if (file.endsWith('.jsonl')) {
        const filePath = path.join(absolutePath, file);
        logs.push(parseDeletionFile(filePath));
      }
    }
  } else {
    // Single file
    logs.push(parseDeletionFile(absolutePath));
  }

  // Calculate summary statistics
  const allEntries = logs.flatMap((l) => l.entries);
  const itemTypeCounts: Record<string, number> = {};
  let validEntries = 0;
  let invalidEntries = 0;
  const uniqueItems = new Set<string>();
  const allInstances = new Set<string>();

  for (const entry of allEntries) {
    if (entry.isValid) {
      validEntries++;
      uniqueItems.add(`${entry.itemType}:${entry.itemId}`);

      itemTypeCounts[entry.itemType] = (itemTypeCounts[entry.itemType] || 0) + 1;

      // Collect all instance IDs from vector clocks
      for (const instanceId of Object.keys(entry.vectorClock)) {
        allInstances.add(instanceId);
      }
    } else {
      invalidEntries++;
    }
  }

  // Conflict detection
  let conflicts;
  if (showConflicts) {
    const itemOccurrences = new Map<string, DeletionEntry[]>();

    for (const entry of allEntries) {
      if (!entry.isValid) continue;

      const key = `${entry.itemType}:${entry.itemId}`;
      if (!itemOccurrences.has(key)) {
        itemOccurrences.set(key, []);
      }
      itemOccurrences.get(key)!.push(entry);
    }

    conflicts = Array.from(itemOccurrences.entries())
      .filter(([_, entries]) => entries.length > 1)
      .map(([key, entries]) => {
        const [itemType, itemId] = key.split(':');
        return {
          itemType: itemType!,
          itemId: itemId!,
          occurrences: entries.length,
          timestamps: entries.map((e) => e.timestamp).sort((a, b) => a - b),
        };
      })
      .sort((a, b) => b.occurrences - a.occurrences);
  }

  return {
    path: absolutePath,
    isDirectory,
    logs,
    summary: {
      totalFiles: logs.length,
      totalEntries: allEntries.length,
      itemTypeCounts,
      validEntries,
      invalidEntries,
      uniqueItems: uniqueItems.size,
      allInstances: Array.from(allInstances),
    },
    conflicts,
  };
}

function formatTimestamp(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toISOString();
}

function dumpDeletion(
  inputPath: string,
  options: { json: boolean; validate: boolean; conflicts: boolean }
): void {
  try {
    const result = parseDeletionPath(inputPath, options.conflicts);

    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    // Human-readable output
    console.log(`\n=== Deletion Log Dump: ${path.basename(result.path)} ===`);
    console.log(`Path: ${result.path}`);
    console.log(`Type: ${result.isDirectory ? 'Directory' : 'File'}\n`);

    if (result.logs.length === 0) {
      console.log('No deletion log files found.\n');
      return;
    }

    for (const log of result.logs) {
      console.log(`--- ${log.file} ---`);
      console.log(`Total entries: ${log.entryCount}`);
      console.log(`Instances in vector clocks: ${log.vectorClockSummary.instances.join(', ')}`);

      if (log.entryCount > 0) {
        console.log('\nMax vector clock values:');
        for (const [instanceId, maxValue] of Object.entries(
          log.vectorClockSummary.maxClockValues
        )) {
          console.log(`  ${instanceId}: ${maxValue}`);
        }
      }

      if (log.entries.length === 0) {
        console.log('  (empty)\n');
        continue;
      }

      console.log('\nDeletion entries:\n');

      for (const entry of log.entries) {
        const prefix = entry.isValid ? '✓' : '✗';

        if (entry.isValid) {
          console.log(
            `  ${prefix} ${entry.itemType}: ${entry.itemId} @ ${formatTimestamp(entry.timestamp)}`
          );
          const clockEntries = Object.entries(entry.vectorClock);
          if (clockEntries.length > 0) {
            console.log(
              `     Vector Clock: ${clockEntries.map(([id, val]) => `${id}:${val}`).join(', ')}`
            );
          }
        } else if (options.validate) {
          console.log(`  ${prefix} [INVALID] Line ${entry.lineNumber}`);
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
    console.log(`Unique deleted items: ${result.summary.uniqueItems}`);
    console.log(`Instances: ${result.summary.allInstances.join(', ')}`);

    // Item type breakdown
    if (Object.keys(result.summary.itemTypeCounts).length > 0) {
      console.log('\n--- Item Type Breakdown ---');
      for (const [itemType, count] of Object.entries(result.summary.itemTypeCounts)) {
        console.log(`  ${itemType}: ${count}`);
      }
    }

    // Conflict analysis
    if (result.conflicts && result.conflicts.length > 0) {
      console.log('\n--- Potential Conflicts (Multiple Deletions) ---');
      console.log(`Items with multiple deletion records: ${result.conflicts.length}`);
      console.log('\nTop conflicts:');
      const top10 = result.conflicts.slice(0, 10);
      for (const conflict of top10) {
        console.log(
          `  ${conflict.itemType}:${conflict.itemId} - ${conflict.occurrences} deletions`
        );
        console.log(
          `    Timestamps: ${conflict.timestamps.map((t) => formatTimestamp(t)).join(', ')}`
        );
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
const conflictsFlag = args.includes('--conflicts');
const fileArgs = args.filter((arg) => !arg.startsWith('--'));

if (fileArgs.length === 0) {
  console.log('Usage: npx ts-node tools/dump-deletion.ts [options] <deletion-dir-or-file>');
  console.log('\nDumps the contents of deletion log files in human-readable format.');
  console.log('\nOptions:');
  console.log('  --json       Output in machine-readable JSON format');
  console.log('  --validate   Show format validation errors');
  console.log('  --conflicts  Show potential vector clock conflicts');
  console.log('\nDeletion log format (JSON):');
  console.log('  {');
  console.log('    "itemType": "note" | "task" | "folder",');
  console.log('    "itemId": "abc123",');
  console.log('    "timestamp": 1234567890,');
  console.log('    "vectorClock": { "instance-1": 42 }');
  console.log('  }');
  console.log('\nExamples:');
  console.log('  npx ts-node tools/dump-deletion.ts /path/to/sd/deletion');
  console.log('  npx ts-node tools/dump-deletion.ts --validate --conflicts /path/to/sd/deletion');
  console.log('  npx ts-node tools/dump-deletion.ts --json /path/to/sd/deletion/deletions.jsonl');
  process.exit(0);
}

dumpDeletion(fileArgs[0], {
  json: jsonFlag,
  validate: validateFlag,
  conflicts: conflictsFlag,
});
