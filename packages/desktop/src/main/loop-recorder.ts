/**
 * Loop Recorder — circular buffer for diagnostic logs.
 *
 * Captures main process logs, renderer console logs, and sync-related events.
 * Holds the last N minutes of logs so the user can dump them when they
 * observe unexpected behavior (e.g., slow sync).
 *
 * Usage:
 *   - Call `loopRecorder.record(source, level, message, ...args)` to add entries
 *   - Call `loopRecorder.dump()` to get the buffer contents
 *   - Call `loopRecorder.install()` to intercept console.* and capture automatically
 */

import { app } from 'electron';

interface LogEntry {
  /** ISO timestamp */
  ts: string;
  /** Millisecond epoch (for sorting/filtering) */
  epoch: number;
  /** Where the log came from */
  source: 'main' | 'renderer' | 'activity-sync' | 'crdt' | 'watcher';
  /** Log level */
  level: 'debug' | 'info' | 'warn' | 'error' | 'log';
  /** The log message */
  message: string;
  /** Window ID if from renderer */
  windowId?: number;
}

interface DiagnosticDump {
  /** When the dump was created */
  dumpedAt: string;
  /** App version */
  appVersion: string;
  /** Platform info */
  platform: string;
  /** How many entries were in the buffer when dumped */
  entryCount: number;
  /** How many entries were dropped due to buffer overflow */
  droppedCount: number;
  /** Time span of the buffer (oldest to newest) */
  timeSpan: { oldest: string; newest: string } | null;
  /** The log entries */
  entries: LogEntry[];
}

const MAX_ENTRIES = 50_000;
const MAX_AGE_MS = 5 * 60 * 1000; // 5 minutes

class LoopRecorder {
  private buffer: LogEntry[] = [];
  private droppedCount = 0;
  private installed = false;
  private originalConsole: {
    log: typeof console.log;
    warn: typeof console.warn;
    error: typeof console.error;
    debug: typeof console.debug;
    info: typeof console.info;
  } | null = null;

  /**
   * Record a log entry into the circular buffer.
   */
  record(
    source: LogEntry['source'],
    level: LogEntry['level'],
    message: string,
    windowId?: number
  ): void {
    const now = Date.now();

    // Evict old entries
    this.evict(now);

    // Evict oldest if at capacity
    if (this.buffer.length >= MAX_ENTRIES) {
      this.buffer.shift();
      this.droppedCount++;
    }

    this.buffer.push({
      ts: new Date(now).toISOString(),
      epoch: now,
      source,
      level,
      message,
      ...(windowId !== undefined ? { windowId } : {}),
    });
  }

  /**
   * Get all buffered entries as a diagnostic dump.
   */
  dump(): DiagnosticDump {
    this.evict(Date.now());

    const entries = [...this.buffer];
    const oldest = entries[0];
    const newest = entries[entries.length - 1];

    return {
      dumpedAt: new Date().toISOString(),
      appVersion: app.getVersion(),
      platform: `${process.platform} ${process.arch}`,
      entryCount: entries.length,
      droppedCount: this.droppedCount,
      timeSpan: oldest && newest ? { oldest: oldest.ts, newest: newest.ts } : null,
      entries,
    };
  }

  /**
   * Install console interception on the main process.
   * After this call, all console.log/warn/error/debug/info output is
   * captured into the buffer AND still forwarded to the original console.
   */
  install(): void {
    if (this.installed) return;
    this.installed = true;

    this.originalConsole = {
      log: console.log.bind(console),
      warn: console.warn.bind(console),
      error: console.error.bind(console),
      debug: console.debug.bind(console),
      info: console.info.bind(console),
    };

    console.log = (...args: unknown[]) => {
      this.recordFromConsole('log', args);
      this.originalConsole!.log(...args);
    };
    console.warn = (...args: unknown[]) => {
      this.recordFromConsole('warn', args);
      this.originalConsole!.warn(...args);
    };
    console.error = (...args: unknown[]) => {
      this.recordFromConsole('error', args);
      this.originalConsole!.error(...args);
    };
    console.debug = (...args: unknown[]) => {
      this.recordFromConsole('debug', args);
      this.originalConsole!.debug(...args);
    };
    console.info = (...args: unknown[]) => {
      this.recordFromConsole('info', args);
      this.originalConsole!.info(...args);
    };
  }

  /**
   * Record a renderer console-message event.
   */
  recordRendererLog(
    level: number,
    message: string,
    _line: number,
    _sourceId: string,
    windowId: number
  ): void {
    // Electron console-message levels: 0=verbose, 1=info, 2=warning, 3=error
    const levelMap: Record<number, LogEntry['level']> = {
      0: 'debug',
      1: 'info',
      2: 'warn',
      3: 'error',
    };
    this.record('renderer', levelMap[level] ?? 'log', message, windowId);
  }

  /** Number of entries currently in the buffer */
  get size(): number {
    return this.buffer.length;
  }

  private recordFromConsole(level: LogEntry['level'], args: unknown[]): void {
    const message = args
      .map((a) => {
        if (typeof a === 'string') return a;
        if (a instanceof Error) return `${a.message}\n${a.stack ?? ''}`;
        try {
          return JSON.stringify(a);
        } catch {
          return String(a);
        }
      })
      .join(' ');

    // Classify source based on message content
    let source: LogEntry['source'] = 'main';
    if (message.includes('[ActivitySync]') || message.includes('[ActivityWatcher]')) {
      source = 'activity-sync';
    } else if (message.includes('[CRDT Manager]') || message.includes('[CRDT]')) {
      source = 'crdt';
    } else if (
      message.includes('[SDWatcher]') ||
      message.includes('[FileWatcher]') ||
      message.includes('[Init]')
    ) {
      source = 'watcher';
    }

    this.record(source, level, message);
  }

  private evict(now: number): void {
    const cutoff = now - MAX_AGE_MS;
    let count = 0;
    while (count < this.buffer.length && this.buffer[count]!.epoch < cutoff) {
      count++;
    }
    if (count > 0) {
      this.buffer.splice(0, count);
      this.droppedCount += count;
    }
  }
}

/** Global singleton */
export const loopRecorder = new LoopRecorder();
