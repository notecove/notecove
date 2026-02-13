import chalk from 'chalk';

/**
 * Global verbose flag
 * Set by main CLI based on --verbose option
 */
let verboseEnabled = false;

export function setVerbose(enabled: boolean) {
  verboseEnabled = enabled;
}

export function isVerbose(): boolean {
  return verboseEnabled;
}

/**
 * Log verbose output (only when --verbose is enabled)
 */
export function verbose(message: string, ...args: unknown[]) {
  if (verboseEnabled) {
    console.error(chalk.dim(message), ...args);
  }
}

/**
 * Log HTTP request
 */
export function logRequest(method: string, path: string) {
  if (verboseEnabled) {
    console.error(chalk.dim(`→ ${method} ${path}`));
  }
}

/**
 * Log HTTP response
 */
export function logResponse(statusCode: number, duration: number) {
  if (verboseEnabled) {
    const statusColor = statusCode >= 200 && statusCode < 300 ? chalk.green : chalk.red;
    console.error(chalk.dim(`← ${statusColor(statusCode)} (${duration}ms)`));
  }
}

/**
 * Log error with stack trace
 */
export function logError(error: Error) {
  if (verboseEnabled) {
    console.error(chalk.red('Error:'), error.message);
    if (error.stack) {
      console.error(chalk.dim(error.stack));
    }
  }
}

/**
 * Log timing information
 */
export function logTiming(label: string, duration: number) {
  if (verboseEnabled) {
    console.error(chalk.dim(`⏱ ${label}: ${duration}ms`));
  }
}
