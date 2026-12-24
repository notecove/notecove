/**
 * Main-process logger singleton
 *
 * Provides a ConsoleLogger instance for the Electron main process.
 * All storage managers and IPC handlers should use this instead of
 * direct console.error/warn calls for structured, level-aware logging.
 *
 * Log level is configurable via NOTECOVE_LOG_LEVEL env var:
 *   NOTECOVE_LOG_LEVEL=debug  — verbose logging (useful for debugging sync issues)
 *   NOTECOVE_LOG_LEVEL=info   — default
 *   NOTECOVE_LOG_LEVEL=warn   — warnings and errors only
 *   NOTECOVE_LOG_LEVEL=error  — errors only
 */

import { ConsoleLogger, LogLevel } from '@notecove/shared';

function getLogLevelFromEnv(): LogLevel {
  const envLevel = process.env['NOTECOVE_LOG_LEVEL']?.toLowerCase();
  switch (envLevel) {
    case 'debug':
      return LogLevel.Debug;
    case 'info':
      return LogLevel.Info;
    case 'warn':
      return LogLevel.Warn;
    case 'error':
      return LogLevel.Error;
    default:
      return LogLevel.Info;
  }
}

export const mainLogger = new ConsoleLogger(getLogLevelFromEnv());
