/**
 * Adds a --json-schema flag (parallel to the existing --json-format text
 * flag) to a commander Command: when set, the command prints the real
 * zod-generated JSON Schema for its --json output and exits.
 */
import type { Command } from 'commander';

export function jsonSchemaOption(command: Command): Command {
  return command.option(
    '--json-schema',
    'Print the --json output as a machine-checkable JSON Schema document and exit'
  );
}
