/**
 * Single source of truth for the fact that a diff passed to `note edit
 * --diff`/`--diff-file` must be generated against `note show --format
 * markdown --raw` output, not plain `--format markdown` — which includes a
 * metadata header that breaks diff application (gh#119).
 */

/** Embeddable sentence fragment: lowercase start, no trailing period. */
export const DIFF_SOURCE_RATIONALE =
  'plain `--format markdown` includes a metadata header that will break diff application';

/**
 * Builds the `notecove note show ... --format markdown --raw` command a
 * diff must be generated against.
 *
 * @param id - Omit for generic help text; pass a real note id to build a
 * concrete, runnable command (or a placeholder like `<id>` for agent-facing
 * instructions).
 */
export function diffSourceCommand(id?: string): string {
  return id
    ? `notecove note show ${id} --format markdown --raw`
    : 'notecove note show --format markdown --raw';
}

/** Full requirement clause, embeddable inside a sentence (lowercase start, no trailing period). */
export function diffSourceRequirement(): string {
  return (
    `diff must be generated against \`${diffSourceCommand()}\` output ` +
    `(${DIFF_SOURCE_RATIONALE})`
  );
}
