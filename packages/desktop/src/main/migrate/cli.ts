/**
 * Migration Tool CLI Parser
 *
 * Parses command-line arguments for the migration tool.
 */

import type { MigrateCliOptions } from './types';

/**
 * Print usage help
 */
export function printUsage(): void {
  console.log(`
NoteCove Migration Tool

Migrates storage directory from legacy format (Base64 IDs, flat structure, hash-based media)
to new format (Base32 IDs, sharded structure, ordinal-based media).

Usage:
  npx ts-node src/main/migrate/index.ts [options]

Options:
  --sd <path>           Storage directory path to migrate (required)
  --profile <id>        Profile ID to migrate (optional, auto-detected if single profile)
  --dry-run             Preview changes without applying them
  --verbose, -v         Show detailed progress information
  --resume              Resume from previous migration attempt
  --yes, -y             Skip confirmation prompts

Examples:
  # Preview migration
  npx ts-node src/main/migrate/index.ts --sd ~/NoteCove/MyNotes --dry-run

  # Run migration
  npx ts-node src/main/migrate/index.ts --sd ~/NoteCove/MyNotes --yes

  # Resume failed migration
  npx ts-node src/main/migrate/index.ts --sd ~/NoteCove/MyNotes --resume

Safety Features:
  - Dry-run mode to preview changes
  - Migration log for resume capability (.migration-log.jsonl)
  - Atomic operations (copy-verify-delete pattern)
  - Pre-migration validation (disk space, file counts)
  - Post-migration validation (broken references check)
  - Legacy fallback (unmapped media files left in place)
`);
}

/**
 * Parse command-line arguments for migration tool
 */
export function parseMigrateArgs(argv: string[]): MigrateCliOptions {
  const options: MigrateCliOptions = {
    profileId: null,
    sdPath: '',
    dryRun: false,
    verbose: false,
    resume: false,
    yes: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const nextArg = argv[i + 1];

    switch (arg) {
      case '--sd':
        if (nextArg && !nextArg.startsWith('-')) {
          options.sdPath = nextArg;
          i++;
        }
        break;

      case '--profile':
        if (nextArg && !nextArg.startsWith('-')) {
          options.profileId = nextArg;
          i++;
        }
        break;

      case '--dry-run':
        options.dryRun = true;
        break;

      case '--verbose':
      case '-v':
        options.verbose = true;
        break;

      case '--resume':
        options.resume = true;
        break;

      case '--yes':
      case '-y':
        options.yes = true;
        break;

      case '--help':
      case '-h':
        printUsage();
        process.exit(0);
        // Unreachable but required for linter
        break;

      default:
        // Handle --sd=<path> format
        if (arg.startsWith('--sd=')) {
          options.sdPath = arg.slice('--sd='.length);
        }
        // Handle --profile=<id> format
        else if (arg.startsWith('--profile=')) {
          options.profileId = arg.slice('--profile='.length);
        }
        break;
    }
  }

  return options;
}

/**
 * Validate CLI options
 */
export function validateMigrateOptions(options: MigrateCliOptions): string[] {
  const errors: string[] = [];

  if (!options.sdPath) {
    errors.push('Missing required option: --sd <path>');
  }

  return errors;
}
