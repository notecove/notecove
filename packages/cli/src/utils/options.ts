import { Option, InvalidArgumentError } from 'commander';

/**
 * Shared Commander option for --user, used by any command that records an author name.
 * Centralised here so changes to the flag name, description, validation, or error message
 * only require one edit rather than one-per-command (avoids shotgun surgery).
 *
 * The argParser rejects blank/whitespace-only values so both missing-flag and empty-string
 * errors flow through Commander's stderr path (consistent UX).
 */
export function userOption(): Option {
  return new Option('--user <name>', 'Your display name')
    .makeOptionMandatory()
    .argParser((value: string) => {
      if (!value.trim()) {
        throw new InvalidArgumentError('value cannot be blank');
      }
      return value.trim();
    });
}
