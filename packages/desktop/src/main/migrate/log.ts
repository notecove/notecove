/**
 * Migration Log
 *
 * Records migration operations to a JSONL file for resume capability.
 */

import * as fs from 'fs/promises';
import { existsSync, createWriteStream, type WriteStream } from 'fs';
import * as readline from 'readline';
import * as path from 'path';
import type { MigrationLogEntry, MigrationOperationType, MigrationOperationStatus } from './types';

const MIGRATION_LOG_FILENAME = '.migration-log.jsonl';

/**
 * Migration log writer/reader for tracking operations
 */
export class MigrationLog {
  private logPath: string;
  private writeStream: WriteStream | null = null;
  private completedOperations: Set<string> = new Set();

  constructor(sdPath: string) {
    this.logPath = path.join(sdPath, MIGRATION_LOG_FILENAME);
  }

  /**
   * Initialize the log - load existing entries if resuming
   */
  async initialize(resume: boolean): Promise<void> {
    if (resume && existsSync(this.logPath)) {
      await this.loadExistingLog();
    }

    // Open write stream in append mode
    this.writeStream = createWriteStream(this.logPath, { flags: 'a' });
  }

  /**
   * Load existing log entries to track what's already completed
   */
  private async loadExistingLog(): Promise<void> {
    const fileStream = await fs.open(this.logPath, 'r');
    const rl = readline.createInterface({
      input: fileStream.createReadStream(),
      crlfDelay: Infinity,
    });

    for await (const line of rl) {
      try {
        const entry = JSON.parse(line) as MigrationLogEntry;
        if (entry.status === 'completed') {
          // Create a unique key for this operation
          const key = this.createOperationKey(entry.operation, entry.entityId);
          this.completedOperations.add(key);
        }
      } catch {
        // Skip invalid lines
      }
    }

    await fileStream.close();
  }

  /**
   * Create a unique key for an operation
   */
  private createOperationKey(operation: MigrationOperationType, entityId: string): string {
    return `${operation}:${entityId}`;
  }

  /**
   * Check if an operation is already completed
   */
  isCompleted(operation: MigrationOperationType, entityId: string): boolean {
    const key = this.createOperationKey(operation, entityId);
    return this.completedOperations.has(key);
  }

  /**
   * Log an operation
   */
  async log(
    operation: MigrationOperationType,
    entityId: string,
    status: MigrationOperationStatus,
    details?: Record<string, unknown>,
    error?: string
  ): Promise<void> {
    const entry: MigrationLogEntry = {
      timestamp: Date.now(),
      operation,
      status,
      entityId,
      ...(details !== undefined && { details }),
      ...(error !== undefined && { error }),
    };

    if (status === 'completed') {
      const key = this.createOperationKey(operation, entityId);
      this.completedOperations.add(key);
    }

    const line = JSON.stringify(entry) + '\n';

    if (this.writeStream) {
      return new Promise((resolve, reject) => {
        this.writeStream!.write(line, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    }
  }

  /**
   * Log start of an operation
   */
  async logStart(
    operation: MigrationOperationType,
    entityId: string,
    details?: Record<string, unknown>
  ): Promise<void> {
    await this.log(operation, entityId, 'in-progress', details);
  }

  /**
   * Log successful completion of an operation
   */
  async logComplete(
    operation: MigrationOperationType,
    entityId: string,
    details?: Record<string, unknown>
  ): Promise<void> {
    await this.log(operation, entityId, 'completed', details);
  }

  /**
   * Log failed operation
   */
  async logFailed(
    operation: MigrationOperationType,
    entityId: string,
    error: string,
    details?: Record<string, unknown>
  ): Promise<void> {
    await this.log(operation, entityId, 'failed', details, error);
  }

  /**
   * Log skipped operation (already done)
   */
  async logSkipped(
    operation: MigrationOperationType,
    entityId: string,
    reason: string
  ): Promise<void> {
    await this.log(operation, entityId, 'skipped', { reason });
  }

  /**
   * Close the log file
   */
  async close(): Promise<void> {
    if (this.writeStream) {
      return new Promise((resolve) => {
        this.writeStream!.end(() => {
          this.writeStream = null;
          resolve();
        });
      });
    }
  }

  /**
   * Get count of completed operations
   */
  getCompletedCount(): number {
    return this.completedOperations.size;
  }

  /**
   * Get the log file path
   */
  getLogPath(): string {
    return this.logPath;
  }
}
