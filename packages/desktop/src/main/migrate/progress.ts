/**
 * Migration Progress Reporter
 *
 * Provides console progress reporting with optional verbose mode.
 */

import type { MigrationStats, ProgressCallback } from './types';
import { createProgressBar, formatDuration, formatNumber } from './utils';

/**
 * ANSI color codes for terminal output
 */
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
};

/**
 * Migration progress reporter
 */
export class ProgressReporter {
  private verbose: boolean;
  private startTime: number = Date.now();
  private currentPhase: string = '';
  private lastProgressLine: string = '';

  constructor(verbose: boolean = false) {
    this.verbose = verbose;
  }

  /**
   * Print a header line
   */
  header(text: string): void {
    console.log('');
    console.log(`${colors.bright}${colors.cyan}═══ ${text} ═══${colors.reset}`);
    console.log('');
  }

  /**
   * Print an info message
   */
  info(text: string): void {
    console.log(`${colors.blue}ℹ${colors.reset} ${text}`);
  }

  /**
   * Print a success message
   */
  success(text: string): void {
    console.log(`${colors.green}✓${colors.reset} ${text}`);
  }

  /**
   * Print a warning message
   */
  warn(text: string): void {
    console.log(`${colors.yellow}⚠${colors.reset} ${text}`);
  }

  /**
   * Print an error message
   */
  error(text: string): void {
    console.log(`${colors.red}✗${colors.reset} ${text}`);
  }

  /**
   * Print a debug message (only in verbose mode)
   */
  debug(text: string): void {
    if (this.verbose) {
      console.log(`${colors.dim}  ${text}${colors.reset}`);
    }
  }

  /**
   * Start a new phase
   */
  startPhase(name: string): void {
    this.currentPhase = name;
    console.log('');
    console.log(`${colors.bright}${colors.blue}▶ ${name}${colors.reset}`);
  }

  /**
   * End the current phase
   */
  endPhase(success: boolean = true): void {
    const elapsed = formatDuration(Date.now() - this.startTime);
    if (success) {
      console.log(`${colors.green}✓${colors.reset} ${this.currentPhase} completed (${elapsed})`);
    } else {
      console.log(`${colors.red}✗${colors.reset} ${this.currentPhase} failed (${elapsed})`);
    }
  }

  /**
   * Update progress (with live updating line)
   */
  progress(current: number, total: number, message?: string): void {
    const bar = createProgressBar(current, total);
    const line = message ? `  ${bar} ${message}` : `  ${bar}`;

    // Clear previous line and write new one
    if (this.lastProgressLine) {
      process.stdout.write('\r' + ' '.repeat(this.lastProgressLine.length) + '\r');
    }
    process.stdout.write(line);
    this.lastProgressLine = line;
  }

  /**
   * Finish the current progress line (add newline)
   */
  finishProgress(): void {
    if (this.lastProgressLine) {
      console.log('');
      this.lastProgressLine = '';
    }
  }

  /**
   * Create a progress callback function
   */
  createCallback(): ProgressCallback {
    return (phase: string, current: number, total: number, message?: string) => {
      if (phase !== this.currentPhase) {
        this.finishProgress();
        this.startPhase(phase);
      }
      this.progress(current, total, message);
    };
  }

  /**
   * Print migration statistics summary
   */
  printStats(stats: MigrationStats): void {
    this.header('Migration Summary');

    const duration = stats.endTime
      ? formatDuration(stats.endTime - stats.startTime)
      : formatDuration(Date.now() - stats.startTime);

    console.log(
      `  Notes:        ${formatNumber(stats.notesMigrated)}/${formatNumber(stats.totalNotes)} migrated`
    );
    console.log(
      `  Folders:      ${formatNumber(stats.foldersMigrated)}/${formatNumber(stats.totalFolders)} migrated`
    );
    console.log(
      `  Media Files:  ${formatNumber(stats.mediaFilesMigrated)}/${formatNumber(stats.totalMediaFiles)} migrated`
    );
    console.log('');

    if (stats.notesFailed > 0 || stats.foldersFailed > 0 || stats.mediaFilesFailed > 0) {
      console.log(`${colors.red}  Failures:${colors.reset}`);
      if (stats.notesFailed > 0) {
        console.log(`    Notes:        ${formatNumber(stats.notesFailed)} failed`);
      }
      if (stats.foldersFailed > 0) {
        console.log(`    Folders:      ${formatNumber(stats.foldersFailed)} failed`);
      }
      if (stats.mediaFilesFailed > 0) {
        console.log(`    Media Files:  ${formatNumber(stats.mediaFilesFailed)} failed`);
      }
      console.log('');
    }

    console.log(`  Duration:     ${duration}`);
    console.log('');
  }

  /**
   * Print dry-run notice
   */
  printDryRunNotice(): void {
    console.log('');
    console.log(
      `${colors.yellow}════════════════════════════════════════════════════════════${colors.reset}`
    );
    console.log(`${colors.yellow}  DRY RUN MODE - No changes will be made${colors.reset}`);
    console.log(
      `${colors.yellow}════════════════════════════════════════════════════════════${colors.reset}`
    );
    console.log('');
  }

  /**
   * Print pre-migration validation results
   */
  printPreValidation(validation: {
    valid: boolean;
    errors: string[];
    warnings: string[];
    estimatedSpaceNeeded: number;
    availableSpace: number;
    noteCount: number;
    folderCount: number;
    mediaFileCount: number;
    alreadyBase32Notes: number;
    alreadyShardedNotes: number;
  }): void {
    this.header('Pre-Migration Validation');

    console.log(`  Notes to migrate:     ${formatNumber(validation.noteCount)}`);
    console.log(`  Folders to migrate:   ${formatNumber(validation.folderCount)}`);
    console.log(`  Media files:          ${formatNumber(validation.mediaFileCount)}`);
    console.log('');
    console.log(`  Already Base32:       ${formatNumber(validation.alreadyBase32Notes)} notes`);
    console.log(`  Already sharded:      ${formatNumber(validation.alreadyShardedNotes)} notes`);
    console.log('');

    const formatBytes = (bytes: number): string => {
      if (bytes < 1024) return `${bytes} B`;
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
      if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
      return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
    };

    console.log(`  Estimated space:      ${formatBytes(validation.estimatedSpaceNeeded)}`);
    console.log(`  Available space:      ${formatBytes(validation.availableSpace)}`);
    console.log('');

    if (validation.warnings.length > 0) {
      console.log(`${colors.yellow}Warnings:${colors.reset}`);
      for (const warning of validation.warnings) {
        console.log(`  ${colors.yellow}⚠${colors.reset} ${warning}`);
      }
      console.log('');
    }

    if (validation.errors.length > 0) {
      console.log(`${colors.red}Errors:${colors.reset}`);
      for (const error of validation.errors) {
        console.log(`  ${colors.red}✗${colors.reset} ${error}`);
      }
      console.log('');
    }

    if (validation.valid) {
      this.success('Pre-migration validation passed');
    } else {
      this.error('Pre-migration validation failed');
    }
  }

  /**
   * Print post-migration validation results
   */
  printPostValidation(validation: {
    valid: boolean;
    errors: string[];
    warnings: string[];
    brokenFolderRefs: string[];
    brokenMediaRefs: string[];
    unmigrated: string[];
  }): void {
    this.header('Post-Migration Validation');

    if (validation.unmigrated.length > 0) {
      console.log(`${colors.yellow}Unmigrated items:${colors.reset}`);
      for (const item of validation.unmigrated.slice(0, 10)) {
        console.log(`  - ${item}`);
      }
      if (validation.unmigrated.length > 10) {
        console.log(`  ... and ${validation.unmigrated.length - 10} more`);
      }
      console.log('');
    }

    if (validation.brokenFolderRefs.length > 0) {
      console.log(`${colors.yellow}Broken folder references:${colors.reset}`);
      for (const ref of validation.brokenFolderRefs.slice(0, 10)) {
        console.log(`  - ${ref}`);
      }
      if (validation.brokenFolderRefs.length > 10) {
        console.log(`  ... and ${validation.brokenFolderRefs.length - 10} more`);
      }
      console.log('');
    }

    if (validation.brokenMediaRefs.length > 0) {
      console.log(`${colors.yellow}Broken media references:${colors.reset}`);
      for (const ref of validation.brokenMediaRefs.slice(0, 10)) {
        console.log(`  - ${ref}`);
      }
      if (validation.brokenMediaRefs.length > 10) {
        console.log(`  ... and ${validation.brokenMediaRefs.length - 10} more`);
      }
      console.log('');
    }

    if (validation.warnings.length > 0) {
      for (const warning of validation.warnings) {
        this.warn(warning);
      }
      console.log('');
    }

    if (validation.errors.length > 0) {
      for (const error of validation.errors) {
        this.error(error);
      }
      console.log('');
    }

    if (validation.valid) {
      this.success('Post-migration validation passed');
    } else {
      this.error('Post-migration validation failed');
    }
  }

  /**
   * Ask for confirmation (returns true if user confirms)
   */
  async confirm(message: string): Promise<boolean> {
    const readline = await import('readline');
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    return new Promise((resolve) => {
      rl.question(`${message} [y/N] `, (answer) => {
        rl.close();
        resolve(answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes');
      });
    });
  }
}
