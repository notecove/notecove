/**
 * CRDTInspector - High-level CRDT file inspection utility
 *
 * Provides convenient methods for inspecting and validating CRDT files
 * in a Storage Directory (SD). Handles the sharded directory structure
 * and provides validation utilities.
 */

import { readdir, readFile, stat } from 'fs/promises';
import { join } from 'path';
import * as Y from 'yjs';
import { applyLogFileToDoc } from './crdt-log-parser';
import { parseCRDTLogSequences, validateSequenceOrder } from './sync-simulator';

export type ItemType = 'note' | 'task';

export interface ValidationResult {
  valid: boolean;
  logCount: number;
  totalSize: number;
  sequenceErrors: string[];
  error?: string;
}

/**
 * CRDTInspector provides high-level inspection of CRDT files in a Storage Directory.
 *
 * Usage:
 * ```typescript
 * const inspector = new CRDTInspector('/path/to/sd');
 * const notePath = await inspector.findNote('5Xwulp123');
 * const validation = await inspector.validateItem('5Xwulp123', 'note');
 * ```
 */
export class CRDTInspector {
  constructor(private readonly sdPath: string) {}

  /**
   * Get the expected path for an item based on its ID.
   * Uses the first two characters for sharding.
   */
  getItemPath(itemId: string, type: ItemType): string {
    const typeDir = type === 'note' ? 'notes' : 'tasks';
    const first = itemId[0];
    const second = itemId[1];
    return join(this.sdPath, typeDir, first, second, itemId);
  }

  /**
   * Find a note by ID in the sharded directory structure.
   * Returns the path if found, null otherwise.
   */
  async findNote(noteId: string): Promise<string | null> {
    return this.findItem(noteId, 'note');
  }

  /**
   * Find a task by ID in the sharded directory structure.
   * Returns the path if found, null otherwise.
   */
  async findTask(taskId: string): Promise<string | null> {
    return this.findItem(taskId, 'task');
  }

  /**
   * Find an item by ID in the sharded directory structure.
   */
  private async findItem(itemId: string, type: ItemType): Promise<string | null> {
    const itemPath = this.getItemPath(itemId, type);

    try {
      const itemStat = await stat(itemPath);
      if (itemStat.isDirectory()) {
        return itemPath;
      }
    } catch {
      // Path doesn't exist
    }

    return null;
  }

  /**
   * List all note IDs in the SD.
   */
  async listNotes(): Promise<string[]> {
    return this.listItems('note');
  }

  /**
   * List all task IDs in the SD.
   */
  async listTasks(): Promise<string[]> {
    return this.listItems('task');
  }

  /**
   * List all items of a given type in the SD.
   */
  private async listItems(type: ItemType): Promise<string[]> {
    const typeDir = type === 'note' ? 'notes' : 'tasks';
    const basePath = join(this.sdPath, typeDir);
    const items: string[] = [];

    try {
      // First level: single character directories
      const firstLevelDirs = await readdir(basePath);

      for (const first of firstLevelDirs) {
        const firstPath = join(basePath, first);

        try {
          const firstStat = await stat(firstPath);
          if (!firstStat.isDirectory() || first.length !== 1) continue;

          // Second level: single character directories
          const secondLevelDirs = await readdir(firstPath);

          for (const second of secondLevelDirs) {
            const secondPath = join(firstPath, second);

            try {
              const secondStat = await stat(secondPath);
              if (!secondStat.isDirectory() || second.length !== 1) continue;

              // Item level: actual item directories
              const itemDirs = await readdir(secondPath);

              for (const itemId of itemDirs) {
                const itemPath = join(secondPath, itemId);
                const itemStat = await stat(itemPath);
                if (itemStat.isDirectory()) {
                  items.push(itemId);
                }
              }
            } catch {
              // Ignore errors at second level
            }
          }
        } catch {
          // Ignore errors at first level
        }
      }
    } catch {
      // Base directory doesn't exist
    }

    return items;
  }

  /**
   * Get CRDT log files for an item.
   */
  async getLogFiles(itemId: string, type: ItemType): Promise<string[]> {
    const itemPath = await this.findItem(itemId, type);
    if (!itemPath) return [];

    const logsPath = join(itemPath, 'logs');

    try {
      const files = await readdir(logsPath);
      return files.filter((f) => f.endsWith('.crdtlog'));
    } catch {
      return [];
    }
  }

  /**
   * Validate an item's CRDT files.
   * Checks that logs exist, are parseable, and have valid sequence order.
   */
  async validateItem(itemId: string, type: ItemType): Promise<ValidationResult> {
    const itemPath = await this.findItem(itemId, type);

    if (!itemPath) {
      return {
        valid: false,
        logCount: 0,
        totalSize: 0,
        sequenceErrors: [],
        error: `Item ${itemId} not found`,
      };
    }

    const logsPath = join(itemPath, 'logs');
    let logFiles: string[];

    try {
      const files = await readdir(logsPath);
      logFiles = files.filter((f) => f.endsWith('.crdtlog'));
    } catch {
      return {
        valid: false,
        logCount: 0,
        totalSize: 0,
        sequenceErrors: [],
        error: `Logs directory not found for ${itemId}`,
      };
    }

    if (logFiles.length === 0) {
      return {
        valid: true,
        logCount: 0,
        totalSize: 0,
        sequenceErrors: [],
      };
    }

    let totalSize = 0;
    const allSequenceErrors: string[] = [];
    let allValid = true;

    for (const logFile of logFiles) {
      const logPath = join(logsPath, logFile);

      try {
        const logStat = await stat(logPath);
        totalSize += logStat.size;

        const validation = await validateSequenceOrder(logPath);
        if (!validation.valid) {
          allValid = false;
          allSequenceErrors.push(...validation.errors.map((e) => `${logFile}: ${e}`));
        }
      } catch (error) {
        allValid = false;
        allSequenceErrors.push(`${logFile}: Error reading file - ${error}`);
      }
    }

    return {
      valid: allValid,
      logCount: logFiles.length,
      totalSize,
      sequenceErrors: allSequenceErrors,
    };
  }

  /**
   * Load and merge all CRDT log files for an item into a Y.Doc.
   * Returns null if the item doesn't exist.
   */
  async loadDocument(itemId: string, type: ItemType): Promise<Y.Doc | null> {
    const itemPath = await this.findItem(itemId, type);
    if (!itemPath) return null;

    const doc = new Y.Doc();
    const logsPath = join(itemPath, 'logs');

    try {
      const files = await readdir(logsPath);
      for (const file of files) {
        if (file.endsWith('.crdtlog')) {
          const data = await readFile(join(logsPath, file));
          applyLogFileToDoc(doc, data);
        }
      }
    } catch {
      // Logs directory may not exist — return empty doc
    }

    return doc;
  }

  /**
   * Get the document state as a plain JSON object.
   * Serializes all Y.Doc shared types: Y.Map becomes a plain object,
   * Y.XmlFragment becomes its XML string representation.
   * Returns null if the item doesn't exist.
   */
  async getDocumentState(itemId: string, type: ItemType): Promise<Record<string, unknown> | null> {
    const doc = await this.loadDocument(itemId, type);
    if (!doc) return null;

    const state: Record<string, unknown> = {};

    // After applyUpdate, doc.share contains AbstractType instances that
    // need to be accessed via typed getters (getMap/getXmlFragment) to
    // materialize properly. We detect the type by checking if _start
    // is set (list-like types like XmlFragment) vs only _map (Map types).
    doc.share.forEach((sharedType, key) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const hasListContent = (sharedType as any)._start != null;
      if (hasListContent) {
        // List-like type — in NoteCove, these are XmlFragment (content)
        const typed = doc.getXmlFragment(key);
        state[key] = typed.toString();
      } else {
        // Map type — metadata, comments, etc.
        const typed = doc.getMap(key);
        state[key] = typed.toJSON();
      }
    });

    return state;
  }
}
