import type { APIClient } from '../client/api-client.js';
import chalk from 'chalk';
import readline from 'readline';
import {
  parseTaskSlug,
  parsedSlugToUuid,
  createSlugMatcher,
  stripBareIdColon,
  type SlugMatch,
} from '@notecove/shared';

/**
 * Interactively prompt the user to pick one task from an ambiguous list.
 * Only called when process.stdin.isTTY is true.
 */
/**
 * Format a slug with the unique prefix highlighted in bold+underline
 * so the distinguishing characters stand out visually.
 */
function highlightSlug(slug: SlugMatch['slug']): string {
  const prefix = slug.uniquePrefix;
  const rest = slug.rest;
  // Format: PROJECT-BOLD_PREFIX:rest
  const parts = slug.full.split('-');
  const projectPrefix = parts[0] ?? '';
  return `${chalk.cyan(projectPrefix)}-${chalk.cyan.bold.underline(prefix)}:${chalk.cyan(rest)}`;
}

async function pickFromMatches(matches: SlugMatch[]): Promise<string> {
  console.error(chalk.yellow('\nAmbiguous slug. Multiple tasks match:\n'));
  matches.forEach((match, i) => {
    console.error(`  ${chalk.bold(String(i + 1))}. ${highlightSlug(match.slug)}  ${match.title}`);
  });

  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
    rl.question(chalk.yellow(`\nPick one (1-${matches.length}): `), (answer) => {
      rl.close();
      const choice = parseInt(answer, 10);
      if (isNaN(choice) || choice < 1 || choice > matches.length) {
        console.error(chalk.red(`Invalid choice: ${answer}`));
        process.exit(1);
      }
      resolve(matches[choice - 1].taskId);
    });
  });
}

/**
 * Resolve a slug or task ID to a task ID
 * Handles:
 * - Full task IDs (UUIDs)
 * - Complete slugs (can be converted directly to EntityId)
 * - Partial slugs (requires searching)
 *
 * Exits process on error (not found, ambiguous)
 */
export async function resolveSlugOrExit(
  client: APIClient,
  slugOrId: string,
  _projectSlugPrefix: string
): Promise<string> {
  // Try parsing as a slug
  const parsed = parseTaskSlug(slugOrId);

  if (parsed) {
    // If it's a complete slug, try to convert it directly
    if (parsed.isComplete) {
      const taskId = parsedSlugToUuid(parsed);
      if (taskId) {
        // Verify the task exists
        try {
          await client.getTask(taskId);
          return taskId;
        } catch {
          // Task doesn't exist, fall through to search
        }
      }
    }

    // Partial slug - use createSlugMatcher for correct prefix matching.
    // This handles the colon separator in slug.full correctly by matching
    // against the raw encoded task ID rather than the formatted slug string.
    const tasks = await client.listTasks({
      projectSlugPrefix: parsed.projectSlugPrefix,
      limit: 10000, // Get all tasks
    });

    const matcher = createSlugMatcher(parsed.projectSlugPrefix, tasks);
    const result = matcher(slugOrId);

    if (result.type === 'not_found') {
      console.error(chalk.red(`Task not found: ${slugOrId}`));
      process.exit(1);
    }

    if (result.type === 'exact') {
      return result.matches[0].taskId;
    }

    // Ambiguous - offer interactive picker on TTY, otherwise error
    if (process.stdin.isTTY) {
      return pickFromMatches(result.matches);
    }
    console.error(chalk.yellow('\nAmbiguous slug. Multiple tasks match:\n'));
    for (const match of result.matches) {
      console.error(`  ${highlightSlug(match.slug)}  ${match.title}`);
    }
    console.error(chalk.yellow('\nPlease use a more specific slug.\n'));
    process.exit(1);
  }

  // Not a valid slug format - might be a raw task ID, possibly a bare
  // "uniquePrefix:rest" ID (project prefix dropped from a displayed slug).
  const idToTry = stripBareIdColon(slugOrId) ?? slugOrId;
  try {
    await client.getTask(idToTry);
    return idToTry;
  } catch {
    console.error(chalk.red(`Invalid task slug or ID: ${slugOrId}`));
    process.exit(1);
  }
}

/**
 * Resolve a slug or task ID to the full TaskResponse, calling process.exit on failure.
 * For complete slugs this makes a single getTask call (no redundant lookup).
 * Use in commands that immediately need both the task ID and task metadata (e.g. delete).
 */
export async function resolveTaskOrExit(
  client: APIClient,
  slugOrId: string,
  _projectSlugPrefix: string
): Promise<import('../types.js').TaskResponse> {
  const parsed = parseTaskSlug(slugOrId);

  if (parsed) {
    if (parsed.isComplete) {
      const taskId = parsedSlugToUuid(parsed);
      if (taskId) {
        try {
          return await client.getTask(taskId);
        } catch {
          // Task doesn't exist, fall through to search
        }
      }
    }

    const tasks = await client.listTasks({
      projectSlugPrefix: parsed.projectSlugPrefix,
      limit: 10000,
    });

    const matcher = createSlugMatcher(parsed.projectSlugPrefix, tasks);
    const result = matcher(slugOrId);

    if (result.type === 'not_found') {
      console.error(chalk.red(`Task not found: ${slugOrId}`));
      process.exit(1);
    }

    if (result.type === 'exact') {
      return await client.getTask(result.matches[0].taskId);
    }

    if (process.stdin.isTTY) {
      const taskId = await pickFromMatches(result.matches);
      return await client.getTask(taskId);
    }
    console.error(chalk.yellow('\nAmbiguous slug. Multiple tasks match:\n'));
    for (const match of result.matches) {
      console.error(`  ${highlightSlug(match.slug)}  ${match.title}`);
    }
    console.error(chalk.yellow('\nPlease use a more specific slug.\n'));
    process.exit(1);
  }

  const idToTry = stripBareIdColon(slugOrId) ?? slugOrId;
  try {
    return await client.getTask(idToTry);
  } catch {
    console.error(chalk.red(`Invalid task slug or ID: ${slugOrId}`));
    process.exit(1);
  }
}

/**
 * Resolve a slug or task ID to a task ID without calling process.exit.
 * Returns { taskId } on success or { error } on failure (not found, ambiguous).
 * Use this in batch contexts where a single failure should not abort the process.
 */
export async function tryResolveSlug(
  client: APIClient,
  slugOrId: string
): Promise<{ taskId: string } | { error: string }> {
  const parsed = parseTaskSlug(slugOrId);

  if (parsed) {
    if (parsed.isComplete) {
      const taskId = parsedSlugToUuid(parsed);
      if (taskId) {
        try {
          await client.getTask(taskId);
          return { taskId };
        } catch {
          // Fall through to search
        }
      }
    }

    const tasks = await client.listTasks({
      projectSlugPrefix: parsed.projectSlugPrefix,
      limit: 10000,
    });

    const matcher = createSlugMatcher(parsed.projectSlugPrefix, tasks);
    const result = matcher(slugOrId);

    if (result.type === 'not_found') {
      return { error: `Task not found: ${slugOrId}` };
    }

    if (result.type === 'exact') {
      return { taskId: result.matches[0].taskId };
    }

    // Ambiguous
    const matchList = result.matches.map((m) => m.slug.full).join(', ');
    return { error: `Ambiguous slug: ${slugOrId} matches ${matchList} — use a more specific slug` };
  }

  // Not a valid slug format — try as raw task ID, possibly a bare
  // "uniquePrefix:rest" ID (project prefix dropped from a displayed slug).
  const idToTry = stripBareIdColon(slugOrId) ?? slugOrId;
  try {
    await client.getTask(idToTry);
    return { taskId: idToTry };
  } catch {
    return { error: `Invalid task slug or ID: ${slugOrId}` };
  }
}

/**
 * Resolve multiple slugs or IDs to task IDs
 */
export async function resolveSlugsOrExit(
  client: APIClient,
  slugsOrIds: string[],
  projectSlugPrefix: string
): Promise<string[]> {
  const results: string[] = [];
  for (const slugOrId of slugsOrIds) {
    results.push(await resolveSlugOrExit(client, slugOrId, projectSlugPrefix));
  }
  return results;
}
