/**
 * Open File Handler
 *
 * Manages file paths received via macOS "Open With" (app.on('open-file')) or
 * from command-line arguments. Paths may arrive before the app is fully
 * initialized, so they are queued and consumed once the renderer is ready.
 */

export interface OpenFileHandler {
  /** Returns the currently queued file path without consuming it. */
  getQueuedPath(): string | null;
  /** Queue a file path, replacing any previously queued path. */
  queuePath(filePath: string): void;
  /** Consume and return the queued path, clearing it. Returns null if none queued. */
  consumePath(): string | null;
}

export interface OpenFileHandlerOptions {
  /** Pre-queue a file path supplied via CLI argv. */
  initialFilePath?: string | null;
}

export function createOpenFileHandler(options?: OpenFileHandlerOptions): OpenFileHandler {
  let queuedPath: string | null = options?.initialFilePath ?? null;

  return {
    getQueuedPath(): string | null {
      return queuedPath;
    },
    queuePath(filePath: string): void {
      queuedPath = filePath;
    },
    consumePath(): string | null {
      const path = queuedPath;
      queuedPath = null;
      return path;
    },
  };
}
