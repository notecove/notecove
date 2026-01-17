#!/usr/bin/env npx ts-node
/**
 * validate-media - Media file integrity validator
 *
 * Usage: npx ts-node tools/validate-media.ts [options] <sd-directory>
 *
 * Options:
 *   --json      Output in machine-readable JSON format
 *   --legacy    Scan only legacy media locations ({SD}/media/)
 *   --current   Scan only current co-located locations ({SD}/notes|tasks/{id}/attachments/)
 *   --verbose   Show detailed information about each media file
 *
 * Validates:
 * - Media file metadata completeness and correctness
 * - File size matches metadata
 * - File extension matches MIME type
 * - Media files are readable
 * - Migration status (legacy vs current location)
 * - Orphaned media and metadata files
 */

import * as fs from 'fs';
import * as path from 'path';

interface MediaMetadata {
  filename: string;
  mimeType: string;
  size: number;
  created: number;
}

interface MediaFile {
  location: 'legacy' | 'current';
  itemType: 'notes' | 'tasks';
  itemId: string;
  ordinal: number;
  extension: string;
  filePath: string;
  metadataPath: string;
  fileExists: boolean;
  metadataExists: boolean;
  metadata?: MediaMetadata;
  fileSize?: number;
  issues: string[];
}

interface ValidationResult {
  sdPath: string;
  totalMediaFiles: number;
  validFiles: number;
  filesWithIssues: number;
  locationBreakdown: {
    legacy: number;
    current: number;
  };
  itemTypeBreakdown: {
    notes: number;
    tasks: number;
  };
  mediaFiles: MediaFile[];
  summary: {
    missingMetadata: number;
    missingMediaFile: number;
    sizeMismatch: number;
    invalidMetadata: number;
    unreadableFile: number;
    mimeTypeMismatch: number;
  };
}

const EXTENSION_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  pdf: 'application/pdf',
};

function parseMetadataFile(metadataPath: string): MediaMetadata | null {
  try {
    const content = fs.readFileSync(metadataPath, 'utf-8');
    const metadata = JSON.parse(content);

    // Validate required fields
    if (
      typeof metadata.filename !== 'string' ||
      typeof metadata.mimeType !== 'string' ||
      typeof metadata.size !== 'number' ||
      typeof metadata.created !== 'number'
    ) {
      return null;
    }

    return metadata as MediaMetadata;
  } catch {
    return null;
  }
}

function validateMediaFile(
  location: 'legacy' | 'current',
  itemType: 'notes' | 'tasks',
  itemId: string,
  ordinal: number,
  extension: string,
  filePath: string,
  metadataPath: string
): MediaFile {
  const issues: string[] = [];
  const fileExists = fs.existsSync(filePath);
  const metadataExists = fs.existsSync(metadataPath);

  let metadata: MediaMetadata | undefined;
  let fileSize: number | undefined;

  if (!fileExists) {
    issues.push('Media file missing');
  } else {
    try {
      const stats = fs.statSync(filePath);
      fileSize = stats.size;

      // Try to read file to check if it's readable
      const fd = fs.openSync(filePath, 'r');
      fs.closeSync(fd);
    } catch (err) {
      issues.push(`File unreadable: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (!metadataExists) {
    issues.push('Metadata file missing');
  } else {
    const parsedMetadata = parseMetadataFile(metadataPath);

    if (!parsedMetadata) {
      issues.push('Invalid metadata JSON or missing required fields');
    } else {
      metadata = parsedMetadata;
      // Validate size matches
      if (fileExists && fileSize !== undefined && metadata.size !== fileSize) {
        issues.push(`Size mismatch: metadata=${metadata.size}, actual=${fileSize}`);
      }

      // Validate MIME type matches extension
      const expectedMime = EXTENSION_TO_MIME[extension.toLowerCase()];
      if (expectedMime && metadata.mimeType !== expectedMime) {
        issues.push(`MIME type mismatch: metadata=${metadata.mimeType}, expected=${expectedMime}`);
      }
    }
  }

  return {
    location,
    itemType,
    itemId,
    ordinal,
    extension,
    filePath,
    metadataPath,
    fileExists,
    metadataExists,
    metadata,
    fileSize,
    issues,
  };
}

function scanCurrentMediaLocation(sdPath: string, itemType: 'notes' | 'tasks'): MediaFile[] {
  const mediaFiles: MediaFile[] = [];
  const itemsPath = path.join(sdPath, itemType);

  if (!fs.existsSync(itemsPath)) {
    return mediaFiles;
  }

  // Scan sharded directories
  const firstLevelDirs = fs.readdirSync(itemsPath);

  for (const firstDir of firstLevelDirs) {
    const firstPath = path.join(itemsPath, firstDir);
    if (!fs.statSync(firstPath).isDirectory()) continue;

    const secondLevelDirs = fs.readdirSync(firstPath);

    for (const secondDir of secondLevelDirs) {
      const secondPath = path.join(firstPath, secondDir);
      if (!fs.statSync(secondPath).isDirectory()) continue;

      const itemDirs = fs.readdirSync(secondPath);

      for (const itemId of itemDirs) {
        const itemPath = path.join(secondPath, itemId);
        if (!fs.statSync(itemPath).isDirectory()) continue;

        const attachmentsPath = path.join(itemPath, 'attachments');
        if (!fs.existsSync(attachmentsPath)) continue;

        const files = fs.readdirSync(attachmentsPath);

        // Find all media files (not .meta.json)
        const mediaFileMap = new Map<number, string[]>();

        for (const file of files) {
          if (file.endsWith('.meta.json')) continue;

          const match = file.match(/^(\d+)\.(.+)$/);
          if (!match) continue;

          const ordinal = parseInt(match[1], 10);
          const extension = match[2];

          if (!mediaFileMap.has(ordinal)) {
            mediaFileMap.set(ordinal, []);
          }
          mediaFileMap.get(ordinal)!.push(extension);
        }

        // Validate each media file
        for (const [ordinal, extensions] of mediaFileMap.entries()) {
          for (const extension of extensions) {
            const filePath = path.join(attachmentsPath, `${ordinal}.${extension}`);
            const metadataPath = path.join(attachmentsPath, `${ordinal}.meta.json`);

            const validated = validateMediaFile(
              'current',
              itemType,
              itemId,
              ordinal,
              extension,
              filePath,
              metadataPath
            );

            mediaFiles.push(validated);
          }
        }

        // Check for orphaned metadata files
        const metadataFiles = files.filter((f) => f.endsWith('.meta.json'));
        for (const metaFile of metadataFiles) {
          const match = metaFile.match(/^(\d+)\.meta\.json$/);
          if (!match) continue;

          const ordinal = parseInt(match[1], 10);

          // Check if any media file exists for this ordinal
          const hasMediaFile = files.some((f) => {
            const m = f.match(/^(\d+)\./);
            return m && parseInt(m[1], 10) === ordinal && !f.endsWith('.meta.json');
          });

          if (!hasMediaFile) {
            // Orphaned metadata - create a placeholder entry
            const metadataPath = path.join(attachmentsPath, metaFile);
            const metadata = parseMetadataFile(metadataPath);

            mediaFiles.push({
              location: 'current',
              itemType,
              itemId,
              ordinal,
              extension: '(unknown)',
              filePath: path.join(attachmentsPath, `${ordinal}.(missing)`),
              metadataPath,
              fileExists: false,
              metadataExists: true,
              metadata: metadata || undefined,
              issues: ['Media file missing (orphaned metadata)'],
            });
          }
        }
      }
    }
  }

  return mediaFiles;
}

function scanLegacyMediaLocation(sdPath: string, itemType: 'notes' | 'tasks'): MediaFile[] {
  const mediaFiles: MediaFile[] = [];
  const legacyPath = path.join(sdPath, 'media', itemType);

  if (!fs.existsSync(legacyPath)) {
    return mediaFiles;
  }

  // Scan sharded directories
  const firstLevelDirs = fs.readdirSync(legacyPath);

  for (const firstDir of firstLevelDirs) {
    const firstPath = path.join(legacyPath, firstDir);
    if (!fs.statSync(firstPath).isDirectory()) continue;

    const secondLevelDirs = fs.readdirSync(firstPath);

    for (const secondDir of secondLevelDirs) {
      const secondPath = path.join(firstPath, secondDir);
      if (!fs.statSync(secondPath).isDirectory()) continue;

      const itemDirs = fs.readdirSync(secondPath);

      for (const itemId of itemDirs) {
        const itemMediaPath = path.join(secondPath, itemId);
        if (!fs.statSync(itemMediaPath).isDirectory()) continue;

        const files = fs.readdirSync(itemMediaPath);

        // Find all media files
        const mediaFileMap = new Map<number, string[]>();

        for (const file of files) {
          if (file.endsWith('.meta.json')) continue;

          const match = file.match(/^(\d+)\.(.+)$/);
          if (!match) continue;

          const ordinal = parseInt(match[1], 10);
          const extension = match[2];

          if (!mediaFileMap.has(ordinal)) {
            mediaFileMap.set(ordinal, []);
          }
          mediaFileMap.get(ordinal)!.push(extension);
        }

        // Validate each media file
        for (const [ordinal, extensions] of mediaFileMap.entries()) {
          for (const extension of extensions) {
            const filePath = path.join(itemMediaPath, `${ordinal}.${extension}`);
            const metadataPath = path.join(itemMediaPath, `${ordinal}.meta.json`);

            const validated = validateMediaFile(
              'legacy',
              itemType,
              itemId,
              ordinal,
              extension,
              filePath,
              metadataPath
            );

            mediaFiles.push(validated);
          }
        }
      }
    }
  }

  return mediaFiles;
}

function validateMedia(
  sdPath: string,
  options: { legacy: boolean; current: boolean }
): ValidationResult {
  const mediaFiles: MediaFile[] = [];

  // Scan current locations
  if (options.current) {
    mediaFiles.push(...scanCurrentMediaLocation(sdPath, 'notes'));
    mediaFiles.push(...scanCurrentMediaLocation(sdPath, 'tasks'));
  }

  // Scan legacy locations
  if (options.legacy) {
    mediaFiles.push(...scanLegacyMediaLocation(sdPath, 'notes'));
    mediaFiles.push(...scanLegacyMediaLocation(sdPath, 'tasks'));
  }

  // Calculate statistics
  const totalMediaFiles = mediaFiles.length;
  const validFiles = mediaFiles.filter((f) => f.issues.length === 0).length;
  const filesWithIssues = totalMediaFiles - validFiles;

  const locationBreakdown = {
    legacy: mediaFiles.filter((f) => f.location === 'legacy').length,
    current: mediaFiles.filter((f) => f.location === 'current').length,
  };

  const itemTypeBreakdown = {
    notes: mediaFiles.filter((f) => f.itemType === 'notes').length,
    tasks: mediaFiles.filter((f) => f.itemType === 'tasks').length,
  };

  const summary = {
    missingMetadata: mediaFiles.filter((f) =>
      f.issues.some((i) => i.includes('Metadata file missing'))
    ).length,
    missingMediaFile: mediaFiles.filter((f) =>
      f.issues.some((i) => i.includes('Media file missing'))
    ).length,
    sizeMismatch: mediaFiles.filter((f) => f.issues.some((i) => i.includes('Size mismatch')))
      .length,
    invalidMetadata: mediaFiles.filter((f) => f.issues.some((i) => i.includes('Invalid metadata')))
      .length,
    unreadableFile: mediaFiles.filter((f) => f.issues.some((i) => i.includes('unreadable'))).length,
    mimeTypeMismatch: mediaFiles.filter((f) =>
      f.issues.some((i) => i.includes('MIME type mismatch'))
    ).length,
  };

  return {
    sdPath,
    totalMediaFiles,
    validFiles,
    filesWithIssues,
    locationBreakdown,
    itemTypeBreakdown,
    mediaFiles,
    summary,
  };
}

function formatMediaFile(file: MediaFile, verbose: boolean): string {
  const statusIcon = file.issues.length === 0 ? '✓' : '✗';
  const locationLabel = file.location === 'legacy' ? 'LEGACY' : 'CURRENT';

  let output = `  ${statusIcon} [${locationLabel}] ${file.itemType}/${file.itemId}/${file.ordinal}.${file.extension}`;

  if (file.issues.length > 0) {
    output += '\n';
    for (const issue of file.issues) {
      output += `      Issue: ${issue}\n`;
    }
  }

  if (verbose && file.metadata) {
    output += `      Metadata: ${file.metadata.filename} (${file.metadata.mimeType}, ${file.metadata.size} bytes)\n`;
    if (file.fileSize !== undefined) {
      output += `      Actual size: ${file.fileSize} bytes\n`;
    }
  }

  return output;
}

function runValidation(
  sdPath: string,
  options: { json: boolean; legacy: boolean; current: boolean; verbose: boolean }
): void {
  const absolutePath = path.resolve(sdPath);

  if (!fs.existsSync(absolutePath)) {
    if (options.json) {
      console.log(JSON.stringify({ error: `SD directory not found: ${absolutePath}` }));
    } else {
      console.error(`Error: SD directory not found: ${absolutePath}`);
    }
    process.exit(1);
  }

  const stat = fs.statSync(absolutePath);
  if (!stat.isDirectory()) {
    if (options.json) {
      console.log(JSON.stringify({ error: `Not a directory: ${absolutePath}` }));
    } else {
      console.error(`Error: Not a directory: ${absolutePath}`);
    }
    process.exit(1);
  }

  try {
    const result = validateMedia(absolutePath, {
      legacy: options.legacy,
      current: options.current,
    });

    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    // Human-readable output
    console.log(`\n=== Media File Validation: ${path.basename(absolutePath)} ===`);
    console.log(`SD Path: ${absolutePath}`);
    console.log(
      `Scanning: ${options.legacy && options.current ? 'Legacy + Current' : options.legacy ? 'Legacy only' : 'Current only'}\n`
    );

    console.log('--- Summary ---');
    console.log(`Total media files: ${result.totalMediaFiles}`);
    console.log(`  Valid: ${result.validFiles}`);
    console.log(`  With issues: ${result.filesWithIssues}\n`);

    console.log('--- Location Breakdown ---');
    console.log(`  Legacy ({SD}/media/): ${result.locationBreakdown.legacy}`);
    console.log(`  Current (co-located): ${result.locationBreakdown.current}\n`);

    console.log('--- Item Type Breakdown ---');
    console.log(`  Notes: ${result.itemTypeBreakdown.notes}`);
    console.log(`  Tasks: ${result.itemTypeBreakdown.tasks}\n`);

    if (result.filesWithIssues > 0) {
      console.log('--- Issue Summary ---');
      console.log(`  Missing metadata: ${result.summary.missingMetadata}`);
      console.log(`  Missing media file: ${result.summary.missingMediaFile}`);
      console.log(`  Size mismatch: ${result.summary.sizeMismatch}`);
      console.log(`  Invalid metadata: ${result.summary.invalidMetadata}`);
      console.log(`  Unreadable file: ${result.summary.unreadableFile}`);
      console.log(`  MIME type mismatch: ${result.summary.mimeTypeMismatch}\n`);
    }

    // Show files with issues
    const filesWithIssues = result.mediaFiles.filter((f) => f.issues.length > 0);
    if (filesWithIssues.length > 0) {
      console.log('--- Files with Issues ---\n');
      for (const file of filesWithIssues) {
        console.log(formatMediaFile(file, options.verbose));
      }
    }

    // Show all files in verbose mode
    if (options.verbose && result.validFiles > 0) {
      console.log('\n--- Valid Files ---\n');
      const validFiles = result.mediaFiles.filter((f) => f.issues.length === 0);
      for (const file of validFiles) {
        console.log(formatMediaFile(file, options.verbose));
      }
    }

    console.log('');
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
const legacyFlag = args.includes('--legacy');
const currentFlag = args.includes('--current');
const verboseFlag = args.includes('--verbose');
const fileArgs = args.filter((arg) => !arg.startsWith('--'));

if (fileArgs.length === 0) {
  console.log('Usage: npx ts-node tools/validate-media.ts [options] <sd-directory>');
  console.log('\nValidates media file integrity and metadata consistency.');
  console.log('\nOptions:');
  console.log('  --json      Output in machine-readable JSON format');
  console.log('  --legacy    Scan only legacy media locations ({SD}/media/)');
  console.log(
    '  --current   Scan only current co-located locations ({SD}/notes|tasks/{id}/attachments/)'
  );
  console.log('  --verbose   Show detailed information about each media file');
  console.log('\nValidation checks:');
  console.log('  - Media file metadata completeness and correctness');
  console.log('  - File size matches metadata');
  console.log('  - File extension matches MIME type');
  console.log('  - Media files are readable');
  console.log('  - Migration status (legacy vs current location)');
  console.log('  - Orphaned media and metadata files');
  console.log('\nExamples:');
  console.log('  npx ts-node tools/validate-media.ts /path/to/sd');
  console.log('  npx ts-node tools/validate-media.ts --legacy /path/to/sd');
  console.log('  npx ts-node tools/validate-media.ts --current --verbose /path/to/sd');
  console.log('  npx ts-node tools/validate-media.ts --json /path/to/sd');
  process.exit(0);
}

// Default to scanning both if neither flag is specified
const scanLegacy = legacyFlag || (!legacyFlag && !currentFlag);
const scanCurrent = currentFlag || (!legacyFlag && !currentFlag);

runValidation(fileArgs[0], {
  json: jsonFlag,
  legacy: scanLegacy,
  current: scanCurrent,
  verbose: verboseFlag,
});
