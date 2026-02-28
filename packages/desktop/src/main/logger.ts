/**
 * Main-process logger singleton
 *
 * Provides a ConsoleLogger instance for the Electron main process.
 * All storage managers and IPC handlers should use this instead of
 * direct console.error/warn calls for structured, level-aware logging.
 */

import { ConsoleLogger } from '@notecove/shared';

export const mainLogger = new ConsoleLogger();
