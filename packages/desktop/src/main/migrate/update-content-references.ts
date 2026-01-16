/**
 * Update Content References
 *
 * Updates note content to replace hash-based media references with ordinal-based references.
 * Old: ![alt](hash.ext)
 * New: ![alt](notes_noteId_ordinal)
 *
 * This phase:
 * 1. Loads media hash mapping from .media-migration-map.json
 * 2. For each note, loads CRDT and extracts content
 * 3. Finds all markdown image references
 * 4. Replaces hash references with ordinal-based references
 * 5. Writes update back to note CRDT
 */

import * as path from 'path';
import * as fs from 'fs/promises';
import { getShardedPath } from '@notecove/shared';
import { NoteDoc, LogReader, writeLogHeader, writeLogRecord } from '@notecove/shared';
import { MigrationLog } from './log';
import { loadMediaHashMapping } from './map-media-hash';
import { NodeFileSystemAdapter } from './node-fs-adapter';
import type { IdMigrationMap } from './types';
import * as Y from 'yjs';

/**
 * Result of updating content references
 */
export interface UpdateContentReferencesResult {
  totalNotes: number;
  notesUpdated: number;
  notesFailed: number;
  referencesUpdated: number;
  success: boolean;
  error?: string;
}

/**
 * Options for updating content references
 */
export interface UpdateContentReferencesOptions {
  dryRun: boolean;
  verbose: boolean;
  profileId: string | null;
  instanceId: string;
  onProgress?: (current: number, total: number, message?: string) => void;
}

/**
 * Update note content references to use ordinal-based media format
 */
export async function updateContentReferences(
  sdPath: string,
  idMap: IdMigrationMap,
  log: MigrationLog,
  options: UpdateContentReferencesOptions
): Promise<UpdateContentReferencesResult> {
  try {
    // Check if already completed (for resume)
    if (log.isCompleted('update-media-reference', 'all-notes')) {
      return {
        totalNotes: 0,
        notesUpdated: 0,
        notesFailed: 0,
        referencesUpdated: 0,
        success: true,
      };
    }

    await log.logStart('update-media-reference', 'all-notes', { sdPath });

    const fsAdapter = new NodeFileSystemAdapter();

    // Load media hash mapping
    const mediaMapping = await loadMediaHashMapping(sdPath);

    if (mediaMapping.length === 0) {
      await log.logComplete('update-media-reference', 'all-notes', {
        message: 'No media mapping found, skipping content updates',
      });
      return {
        totalNotes: 0,
        notesUpdated: 0,
        notesFailed: 0,
        referencesUpdated: 0,
        success: true,
      };
    }

    // Build hash lookup map: hash.ext → {noteId, ordinal}
    const hashLookup = new Map<string, { noteId: string; ordinal: number }>();
    for (const entry of mediaMapping) {
      const key = `${entry.hash}.${entry.ext}`;
      hashLookup.set(key, { noteId: entry.noteId, ordinal: entry.ordinal });
    }

    if (options.verbose) {
      console.log(`Built lookup map with ${hashLookup.size} media files`);
    }

    // Get all note entries from ID map
    const noteEntries = Object.values(idMap.notes);
    const totalNotes = noteEntries.length;

    let notesUpdated = 0;
    let notesFailed = 0;
    let referencesUpdated = 0;
    let current = 0;

    for (const noteEntry of noteEntries) {
      current++;
      const noteId = noteEntry.newId; // Use Base32 ID

      options.onProgress?.(
        current,
        totalNotes,
        `Updating references in ${noteId.substring(0, 8)}...`
      );

      try {
        // Get note paths (sharded)
        const itemPath = getShardedPath('notes', noteId);
        const noteDir = path.join(sdPath, itemPath.slice(0, -1)); // Remove trailing slash
        const logsPath = path.join(noteDir, 'logs');

        // Check if note directory exists
        const noteDirExists = await fsAdapter.exists(noteDir);
        if (!noteDirExists) {
          if (options.verbose) {
            console.warn(`Note directory not found: ${noteId}`);
          }
          continue;
        }

        // Load note CRDT
        const noteDoc = new NoteDoc(noteId);
        const logFiles = await LogReader.listLogFiles(logsPath, fsAdapter);

        if (logFiles.length === 0) {
          if (options.verbose) {
            console.warn(`No log files found for note: ${noteId}`);
          }
          continue;
        }

        // Apply all log records
        for (const logFile of logFiles) {
          const records = await LogReader.readAllRecords(logFile.path, fsAdapter);
          for (const record of records) {
            Y.applyUpdate(noteDoc.doc, record.data, 'load');
          }
        }

        // Extract note content
        const content = noteDoc.getContentText();

        // Find all markdown image references: ![alt](ref)
        const imageRegex = /!\[([^\]]*)\]\(([^)]+)\)/g;
        let match: RegExpExecArray | null;
        const replacements: Array<{ original: string; replacement: string }> = [];

        while ((match = imageRegex.exec(content)) !== null) {
          const altText = match[1];
          const ref = match[2];

          if (!ref) continue;

          // Check if this is a hash-based reference (hash.ext format)
          const hashMatch = /^([a-f0-9]+)\.([a-z0-9]+)$/i.exec(ref);
          if (!hashMatch) {
            // Not a hash reference, skip
            continue;
          }

          // Look up in hash mapping
          const hashKey = ref.toLowerCase();
          const mappingEntry = hashLookup.get(hashKey);

          if (!mappingEntry) {
            if (options.verbose) {
              console.warn(`No mapping found for media reference: ${ref} in note ${noteId}`);
            }
            continue;
          }

          // Build new reference: notes_{noteId}_{ordinal}
          const newRef = `notes_${mappingEntry.noteId}_${mappingEntry.ordinal}`;

          replacements.push({
            original: `![${altText}](${ref})`,
            replacement: `![${altText}](${newRef})`,
          });
        }

        if (replacements.length === 0) {
          // No references to update
          continue;
        }

        if (options.verbose) {
          console.log(`Found ${replacements.length} references to update in note ${noteId}`);
        }

        if (options.dryRun) {
          referencesUpdated += replacements.length;
          notesUpdated++;
          continue;
        }

        // Apply replacements directly to Yjs content structure
        noteDoc.doc.transact(() => {
          // Iterate through all paragraph elements
          for (let i = 0; i < noteDoc.content.length; i++) {
            const elem = noteDoc.content.get(i);
            if (elem instanceof Y.XmlElement && elem.nodeName === 'paragraph') {
              // Get all text content from this paragraph
              const textNodes: Y.XmlText[] = [];
              for (let j = 0; j < elem.length; j++) {
                const child = elem.get(j);
                if (child instanceof Y.XmlText) {
                  textNodes.push(child);
                }
              }

              // For each text node, apply replacements
              for (const textNode of textNodes) {
                // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
                let textContent = textNode.toString();
                let modified = false;

                for (const { original, replacement } of replacements) {
                  // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
                  if (textContent.includes(original)) {
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
                    textContent = textContent.replace(original, replacement);
                    modified = true;
                  }
                }

                if (modified) {
                  // Replace the entire text node content
                  const length = textNode.length;
                  textNode.delete(0, length);
                  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
                  textNode.insert(0, textContent);
                }
              }
            }
          }
        }, 'migration');

        // Write update to log file
        const update = Y.encodeStateAsUpdate(noteDoc.doc);
        const timestamp = Date.now();
        const migrationLogFile = path.join(
          logsPath,
          `${options.profileId || 'migration'}.${options.instanceId}.${timestamp}.crdtlog`
        );

        // Create a properly formatted log file
        const header = writeLogHeader();
        const record = writeLogRecord(timestamp, 0, update); // sequence 0 for migration

        // Concatenate header and record
        const logFile = new Uint8Array(header.length + record.length);
        logFile.set(header, 0);
        logFile.set(record, header.length);

        await fs.writeFile(migrationLogFile, logFile);

        referencesUpdated += replacements.length;
        notesUpdated++;

        // Log progress every 100 notes
        if (notesUpdated % 100 === 0) {
          await log.logComplete('update-media-reference', `progress-${notesUpdated}`, {
            notesUpdated,
            referencesUpdated,
          });
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        await log.logFailed('update-media-reference', noteId, errorMessage);
        notesFailed++;

        if (options.verbose) {
          console.error(`Failed to update references in note ${noteId}: ${errorMessage}`);
        }
      }
    }

    await log.logComplete('update-media-reference', 'all-notes', {
      notesUpdated,
      notesFailed,
      referencesUpdated,
      totalNotes,
    });

    return {
      totalNotes,
      notesUpdated,
      notesFailed,
      referencesUpdated,
      success: notesFailed === 0,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    await log.logFailed('update-media-reference', 'all-notes', errorMessage);
    return {
      totalNotes: 0,
      notesUpdated: 0,
      notesFailed: 0,
      referencesUpdated: 0,
      success: false,
      error: errorMessage,
    };
  }
}

/**
 * Verify content references have been updated correctly
 */
export async function verifyContentReferences(
  sdPath: string,
  idMap: IdMigrationMap
): Promise<{
  valid: boolean;
  errors: string[];
  warnings: string[];
}> {
  const errors: string[] = [];
  const warnings: string[] = [];

  try {
    const fsAdapter = new NodeFileSystemAdapter();

    // Load media hash mapping
    const mediaMapping = await loadMediaHashMapping(sdPath);

    if (mediaMapping.length === 0) {
      warnings.push('No media mapping found');
      return { valid: true, errors, warnings };
    }

    // Build set of valid hash references (should all be gone after migration)
    const hashSet = new Set<string>();
    for (const entry of mediaMapping) {
      hashSet.add(`${entry.hash}.${entry.ext}`.toLowerCase());
    }

    // Sample check some notes (not all, for performance)
    const noteEntries = Object.values(idMap.notes);
    const sampleSize = Math.min(100, noteEntries.length);
    let checkedCount = 0;

    for (let i = 0; i < sampleSize; i++) {
      const noteEntry = noteEntries[i];
      if (!noteEntry) continue;

      const noteId = noteEntry.newId;

      try {
        // Get note paths
        const itemPath = getShardedPath('notes', noteId);
        const noteDir = path.join(sdPath, itemPath.slice(0, -1));
        const logsPath = path.join(noteDir, 'logs');

        // Check if note exists
        const noteDirExists = await fsAdapter.exists(noteDir);
        if (!noteDirExists) {
          continue;
        }

        // Load note CRDT
        const noteDoc = new NoteDoc(noteId);
        const logFiles = await LogReader.listLogFiles(logsPath, fsAdapter);

        if (logFiles.length === 0) {
          continue;
        }

        // Apply all log records
        for (const logFile of logFiles) {
          const records = await LogReader.readAllRecords(logFile.path, fsAdapter);
          for (const record of records) {
            Y.applyUpdate(noteDoc.doc, record.data, 'load');
          }
        }

        // Extract content and check for hash references
        const content = noteDoc.getContentText();
        const imageRegex = /!\[([^\]]*)\]\(([^)]+)\)/g;
        let match: RegExpExecArray | null;

        while ((match = imageRegex.exec(content)) !== null) {
          const ref = match[2];
          if (!ref) continue;

          // Check if this is still a hash-based reference
          const hashMatch = /^([a-f0-9]+)\.([a-z0-9]+)$/i.exec(ref);
          if (hashMatch && hashSet.has(ref.toLowerCase())) {
            errors.push(`Note ${noteId} still contains hash-based media reference: ${ref}`);
          }
        }

        checkedCount++;
        if (checkedCount >= 100) {
          break;
        }
      } catch (error) {
        warnings.push(
          `Failed to verify note ${noteId}: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
  } catch (error) {
    errors.push(
      `Failed to verify content references: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
