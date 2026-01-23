import type { APIClient } from '../client/api-client.js';
import chalk from 'chalk';
import { parseTaskSlug, parsedSlugToUuid } from '@notecove/shared';

/**
 * Resolve a slug or task ID to a task ID
 * Handles:
 * - Full task IDs (UUIDs)
 * - Complete slugs (can be converted directly to UUID)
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

    // Partial slug - need to search for matches
    // List all tasks and find matches by encoded ID prefix
    const tasks = await client.listTasks({
      projectSlugPrefix: parsed.projectSlugPrefix,
      limit: 10000, // Get all tasks
    });

    // Find tasks whose slug starts with the input
    const matches = tasks.filter(
      (t) => t.slug.short.startsWith(slugOrId) || t.slug.full.startsWith(slugOrId)
    );

    if (matches.length === 0) {
      console.error(chalk.red(`Task not found: ${slugOrId}`));
      process.exit(1);
    }

    if (matches.length === 1) {
      return matches[0].id;
    }

    // Ambiguous - show matches
    console.error(chalk.yellow('\nAmbiguous slug. Multiple tasks match:\n'));
    for (const match of matches) {
      console.error(`  ${chalk.cyan(match.slug.short)}  ${match.title}`);
    }
    console.error(chalk.yellow('\nPlease use a more specific slug.\n'));
    process.exit(1);
  }

  // Not a valid slug format - might be a raw task ID
  // Try to use it as a task ID
  try {
    await client.getTask(slugOrId);
    return slugOrId;
  } catch {
    console.error(chalk.red(`Invalid task slug or ID: ${slugOrId}`));
    process.exit(1);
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
