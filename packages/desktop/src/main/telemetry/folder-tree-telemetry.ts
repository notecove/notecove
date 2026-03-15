/**
 * FolderTreeTelemetry - Persistent JSONL logger for folder tree lifecycle events.
 *
 * Captures load, reload, update, error, and integrity events to a rotating
 * log file for post-mortem diagnosis of folder tree corruption.
 */

import * as fs from 'fs/promises';
import * as path from 'path';

export type FolderTreeEventType =
  | 'load'
  | 'load_error'
  | 'reload'
  | 'integrity_violation'
  | 'update'
  | 'cache_miss';

export interface FolderTreeEvent {
  timestamp: number;
  event: FolderTreeEventType;
  sdId: string;
  [key: string]: unknown;
}

interface TelemetryOptions {
  maxFileSizeBytes?: number;
}

const DEFAULT_MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

export class FolderTreeTelemetry {
  private readonly logPath: string;
  private readonly maxFileSizeBytes: number;
  private currentSize = 0;
  private initialized = false;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(logPath: string, options?: TelemetryOptions) {
    this.logPath = logPath;
    this.maxFileSizeBytes = options?.maxFileSizeBytes ?? DEFAULT_MAX_FILE_SIZE;
  }

  async logLoad(
    sdId: string,
    entryCount: number,
    durationMs: number,
    source: string
  ): Promise<void> {
    await this.appendEvent({ event: 'load', sdId, entryCount, durationMs, source });
  }

  async logLoadError(sdId: string, error: Error): Promise<void> {
    await this.appendEvent({
      event: 'load_error',
      sdId,
      errorMessage: error.message,
      errorName: error.name,
    });
  }

  async logReload(
    sdId: string,
    entriesBefore: number,
    entriesAfter: number,
    durationMs: number,
    trigger: string
  ): Promise<void> {
    await this.appendEvent({
      event: 'reload',
      sdId,
      entriesBefore,
      entriesAfter,
      durationMs,
      trigger,
    });
  }

  async logIntegrityViolation(
    sdId: string,
    currentCount: number,
    highWaterMark: number,
    details: string
  ): Promise<void> {
    await this.appendEvent({
      event: 'integrity_violation',
      sdId,
      currentCount,
      highWaterMark,
      details,
    });
  }

  async logUpdate(sdId: string, operation: string, entryCount: number): Promise<void> {
    await this.appendEvent({ event: 'update', sdId, operation, entryCount });
  }

  async logCacheMiss(sdId: string, logFileCount: number): Promise<void> {
    await this.appendEvent({ event: 'cache_miss', sdId, logFileCount });
  }

  async close(): Promise<void> {
    await this.writeQueue;
  }

  private async appendEvent(fields: Record<string, unknown>): Promise<void> {
    const event: FolderTreeEvent = {
      ...(fields as FolderTreeEvent),
      timestamp: Date.now(),
    };

    // Serialize writes to avoid interleaving
    this.writeQueue = this.writeQueue.then(() => this.doAppend(event)).catch(() => {});
    await this.writeQueue;
  }

  private async doAppend(event: FolderTreeEvent): Promise<void> {
    try {
      await this.ensureInitialized();
      const line = JSON.stringify(event) + '\n';
      const lineSize = Buffer.byteLength(line, 'utf-8');

      // Rotate before writing so the current file always has at least one event
      if (this.currentSize > 0 && this.currentSize + lineSize >= this.maxFileSizeBytes) {
        await this.rotate();
      }

      await fs.appendFile(this.logPath, line, 'utf-8');
      this.currentSize += lineSize;
    } catch {
      // Telemetry must never throw - silently drop the event
    }
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) return;

    const dir = path.dirname(this.logPath);
    await fs.mkdir(dir, { recursive: true });

    try {
      const stat = await fs.stat(this.logPath);
      this.currentSize = stat.size;
    } catch {
      this.currentSize = 0;
    }

    this.initialized = true;
  }

  private async rotate(): Promise<void> {
    const rotatedPath = this.logPath + '.1';
    try {
      // Remove old rotated file if it exists
      await fs.rm(rotatedPath, { force: true });
    } catch {
      // ignore
    }
    await fs.rename(this.logPath, rotatedPath);
    this.currentSize = 0;
    this.initialized = false;
  }
}
