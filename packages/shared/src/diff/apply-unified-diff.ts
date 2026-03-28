/**
 * Unified diff application utility.
 *
 * Parses and applies a unified diff (as produced by `diff -u` or `git diff`)
 * to a string. Throws DiffApplyError if the diff cannot be applied cleanly
 * (context or deletion lines do not match the source text).
 */

export class DiffApplyError extends Error {
  /** Surrounding lines from the note content at the point of failure, for display in error output. */
  readonly context?: string;

  constructor(message: string, context?: string) {
    super(message);
    this.name = 'DiffApplyError';
    this.context = context;
  }
}

/**
 * Format a snippet of lines around a failing position for display in error output.
 * Uses → to mark the failing line and includes up to 3 lines before/after.
 */
function buildContext(lines: string[], failPos: number): string {
  const start = Math.max(0, failPos - 3);
  const end = Math.min(lines.length - 1, failPos + 3);
  const result: string[] = [];
  for (let i = start; i <= end; i++) {
    const lineNum = i + 1; // 1-based
    const marker = i === failPos ? '→' : ' ';
    const suffix = i === failPos ? '  <-- here' : '';
    result.push(`${marker} ${lineNum}: ${lines[i]}${suffix}`);
  }
  return result.join('\n');
}

interface Hunk {
  /** 1-based start line in the original file */
  origStart: number;
  /** number of lines from original file */
  origCount: number;
  lines: Array<{ type: ' ' | '+' | '-'; text: string }>;
}

/**
 * Parse unified diff text into an array of hunks.
 * Skips the file header lines (--- / +++).
 */
function parseHunks(diff: string): Hunk[] {
  const diffLines = diff.split('\n');
  const hunks: Hunk[] = [];
  let i = 0;

  // Skip header lines (--- and +++)
  while (
    i < diffLines.length &&
    (diffLines[i].startsWith('---') || diffLines[i].startsWith('+++'))
  ) {
    i++;
  }

  while (i < diffLines.length) {
    const line = diffLines[i];
    if (!line.startsWith('@@')) {
      i++;
      continue;
    }

    // Parse @@ -origStart[,origCount] +newStart[,newCount] @@
    const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!match) {
      throw new DiffApplyError(`Malformed hunk header: ${line}`);
    }

    const origStart = parseInt(match[1], 10);
    const origCount = match[2] !== undefined ? parseInt(match[2], 10) : 1;

    const hunkLines: Hunk['lines'] = [];
    i++;

    while (i < diffLines.length && !diffLines[i].startsWith('@@')) {
      const hunkLine = diffLines[i];
      // Stop at end of diff or next file header
      if (hunkLine.startsWith('---') || hunkLine.startsWith('+++')) break;
      if (hunkLine === '' && i === diffLines.length - 1) {
        // Trailing empty line at end of diff — skip
        i++;
        break;
      }

      if (hunkLine.startsWith('+')) {
        hunkLines.push({ type: '+', text: hunkLine.slice(1) });
      } else if (hunkLine.startsWith('-')) {
        hunkLines.push({ type: '-', text: hunkLine.slice(1) });
      } else if (hunkLine.startsWith(' ')) {
        hunkLines.push({ type: ' ', text: hunkLine.slice(1) });
      } else if (hunkLine === '') {
        // Empty line in middle of hunk — treat as context (empty line)
        hunkLines.push({ type: ' ', text: '' });
      }
      // Skip "\ No newline at end of file" markers
      i++;
    }

    hunks.push({ origStart, origCount, lines: hunkLines });
  }

  return hunks;
}

/**
 * Apply a unified diff to an original string.
 *
 * The diff must have been generated against the same content (e.g., via
 * `notecove note show --format markdown`). Context and deletion lines are
 * validated against the original; any mismatch throws DiffApplyError.
 *
 * @throws {DiffApplyError} if the diff does not apply cleanly
 */
export function applyUnifiedDiff(original: string, diff: string): string {
  const hunks = parseHunks(diff);

  if (hunks.length === 0) {
    return original;
  }

  // Split into lines, preserving whether the file had a trailing newline
  const hadTrailingNewline = original.endsWith('\n');
  const origLines = original === '' ? [] : original.split('\n');

  // Remove the artificial empty string caused by trailing newline split
  if (hadTrailingNewline && origLines.length > 0 && origLines[origLines.length - 1] === '') {
    origLines.pop();
  }

  // Apply hunks in order, tracking offset from original to result positions
  const resultLines: string[] = [...origLines];
  let offset = 0; // lines inserted minus lines deleted so far

  for (const hunk of hunks) {
    // origStart is 1-based; convert to 0-based index
    // Special case: origStart=0 means "before first line" (append-only at start)
    const insertPos = hunk.origStart === 0 ? 0 : hunk.origStart - 1;
    const pos = insertPos + offset; // position in resultLines

    if (pos > resultLines.length) {
      throw new DiffApplyError(
        `Hunk starts at line ${hunk.origStart} but file only has ${origLines.length} lines`
      );
    }

    // Collect the new lines for this hunk, validating context and deletions
    const newHunkLines: string[] = [];
    let resultPos = pos;

    for (const hunkLine of hunk.lines) {
      if (hunkLine.type === ' ') {
        // Context line: must match
        if (resultPos >= resultLines.length) {
          throw new DiffApplyError(
            `Context line "${hunkLine.text}" not found at position ${resultPos + 1} (past end of file)`
          );
        }
        if (resultLines[resultPos] !== hunkLine.text) {
          throw new DiffApplyError(
            `Context mismatch at line ${resultPos + 1}: expected "${hunkLine.text}", got "${resultLines[resultPos]}"`,
            buildContext(resultLines, resultPos)
          );
        }
        newHunkLines.push(hunkLine.text);
        resultPos++;
      } else if (hunkLine.type === '-') {
        // Deletion: must match, do NOT add to result
        if (resultPos >= resultLines.length) {
          throw new DiffApplyError(
            `Deletion line "${hunkLine.text}" not found at position ${resultPos + 1} (past end of file)`
          );
        }
        if (resultLines[resultPos] !== hunkLine.text) {
          throw new DiffApplyError(
            `Deletion mismatch at line ${resultPos + 1}: expected "${hunkLine.text}", got "${resultLines[resultPos]}"`,
            buildContext(resultLines, resultPos)
          );
        }
        resultPos++;
      } else {
        // Addition: add to result
        newHunkLines.push(hunkLine.text);
      }
    }

    // Replace the hunk range in resultLines
    const deleteCount = resultPos - pos;
    resultLines.splice(pos, deleteCount, ...newHunkLines);
    offset += newHunkLines.length - deleteCount;
  }

  // Reconstruct the string
  const result = resultLines.join('\n');

  // Preserve trailing newline behaviour from original, or add one if the diff
  // produced new lines (new content conventionally ends with newline)
  if (hadTrailingNewline || (resultLines.length > origLines.length && !result.endsWith('\n'))) {
    return result + '\n';
  }
  return result;
}
