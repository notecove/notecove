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

/**
 * Shared --format option for `comments add|reply` on notes and tasks.
 * Markdown is the default; prosemirror takes a ProseMirror doc serialized as JSON.
 */
export function commentFormatOption(): Option {
  return new Option(
    '--format <format>',
    'How the comment text is interpreted: markdown (default) or prosemirror (a ProseMirror doc as JSON)'
  ).choices(['markdown', 'prosemirror']);
}

/** Shared --fields option for `comments list`: opt in to bulky fields. */
export function commentFieldsOption(): Option {
  return new Option(
    '--fields <list>',
    'Extra fields to include (comma-separated). Allowed: contentJson (the ProseMirror doc of rich comments; null for legacy comments). `content` is always markdown.'
  );
}
