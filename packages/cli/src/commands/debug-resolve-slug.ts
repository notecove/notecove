import { Command } from 'commander';
import chalk from 'chalk';
import { parseTaskSlug, createSlugMatcher } from '@notecove/shared';
import { getConfigOrFail, getClient } from '../utils/index.js';

/**
 * Debug tooling for gh#130 (ticket autolink): exercises the same slug-prefix
 * resolution semantics the autolink feature relies on (parseTaskSlug +
 * createSlugMatcher, also used by resolveSlugOrExit) without going through the
 * editor UI, so a candidate like "FOO-abc" can be checked in isolation.
 */
export const debugResolveSlugCommand = new Command('resolve-slug')
  .description('Resolve a "PROJECT-partialId" slug candidate against real tasks (debug tool)')
  .argument('<slug>', 'Slug candidate, e.g. FOO-abc')
  .action(async (slug: string) => {
    const parsed = parseTaskSlug(slug);
    if (!parsed) {
      console.error(chalk.red(`Not a slug-shaped candidate: ${slug}`));
      process.exit(1);
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    const tasks = await client.listTasks({
      projectSlugPrefix: parsed.projectSlugPrefix,
      limit: 10000,
    });
    const matcher = createSlugMatcher(parsed.projectSlugPrefix, tasks);
    const result = matcher(slug);

    console.log(chalk.bold(`Resolution: ${result.type}`));
    if (result.matches.length === 0) {
      console.log(chalk.dim('  (no matches)'));
      return;
    }
    for (const match of result.matches) {
      console.log(`  ${chalk.cyan(match.slug.full)}  ${match.title}  ${chalk.dim(match.taskId)}`);
    }
  });
